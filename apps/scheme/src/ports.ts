import { Reader } from './reader.ts';
import { character, type Objects } from './objects.ts';
import { datum } from './datum.ts';
import { write } from './write.ts';
import { BYTES, EOF, FALSE, TRUE, WORD, wrappers } from './values.ts';

interface Port {
  input: boolean;
  open: boolean;
  reader?: Reader;
  bytes?: number[];
  cursor: number;
  text: string;
}
const states = new WeakMap<Objects, Map<bigint, Port>>();
const truth = (x: unknown) => x ? TRUE : FALSE;
const index = (x: bigint) => Number(x >> 2n);
const integer = (n: number) => BigInt(n) << 2n;
const byteView = (o: Objects, x: bigint) => {
  if ((x & ~0xfffffff8n) !== (BYTES | TRUE)) throw Error('expected a bytevector');
  const p = Number(x & 0xfffffff8n);
  return new Uint8Array(o.view.buffer, p + WORD, o.view.getUint32(p, true));
};
function bytes(o: Objects, data: number[]) {
  const p = o.allocate(WORD + data.length);
  o.view.setUint32(p, data.length, true);
  new Uint8Array(o.view.buffer, p + WORD, data.length).set(data);
  return BYTES | BigInt(p) | TRUE;
}
const operations = [
  'open-input-file', 'file-exists?', 'delete-file', 'get-environment-variable', 'get-environment-variables',
  'command-line', 'current-second', 'current-jiffy', 'jiffies-per-second', 'features',
  'current-input-port', 'current-output-port', 'current-error-port',
  'open-input-string', 'open-output-string', 'open-input-bytevector', 'open-output-bytevector',
  'get-output-string', 'get-output-bytevector', 'port?', 'input-port?', 'output-port?',
  'input-port-open?', 'output-port-open?', 'textual-port?', 'binary-port?',
  'close-input-port', 'close-output-port', 'close-port', 'flush-output-port',
  'eof-object', 'eof-object?', 'read', 'read-char', 'peek-char', 'read-line', 'read-string',
  'char-ready?', 'u8-ready?', 'read-u8', 'peek-u8', 'read-bytevector', 'read-bytevector!',
  'write-char', 'write-string', 'write-u8', 'write-bytevector', 'write', 'write-shared',
  'write-simple', 'display', 'newline',
];

function invoke(o: Objects, name: string, args: bigint[]) {
  let ports = states.get(o);
  if (!ports) states.set(o, ports = new Map());
  const [x, y, from, to] = args;
  const system = o.system;
  switch (name) {
    case 'get-environment-variable': {
      const value = system.environment?.get(o.text(x));
      return value === undefined ? FALSE : o.spelling(value);
    }
    case 'get-environment-variables': return o.list(Array.from(system.environment ?? [],
      ([k, v]) => o.pair(o.spelling(k), o.spelling(v))));
    case 'command-line': return o.list((system.commandLine ?? []).map(s => o.spelling(s)));
    case 'current-second': return o.number(system.seconds?.() ?? Date.now() / 1000);
    case 'current-jiffy':
      o.jiffy = Math.max(o.jiffy, Math.floor(system.milliseconds?.() ?? Date.now()));
      return o.number(BigInt(o.jiffy));
    case 'jiffies-per-second': return integer(1000);
    case 'features': return o.list(['r7rs', 'ctk', 'exact-closed', 'exact-complex', 'ratios']
      .map(s => o.spelling(s, true)));
    case 'file-exists?': return truth(o.text(x) === '.' || system.files?.has(o.text(x)));
    case 'delete-file': return system.files?.delete(o.text(x)) ? FALSE : o.failure('file', 'file not found');
    case 'open-input-file': {
      const text = system.files?.get(o.text(x));
      if (text === undefined) return o.failure('file', 'file not found');
      return invoke(o, 'open-input-string', [o.spelling(text)]);
    }
  }
  if (name === 'eof-object') return EOF;
  if (name === 'eof-object?') return truth(x === EOF);
  if (name.startsWith('open-') || name.startsWith('current-')) {
    const input = name.includes('input'), binary = name.endsWith('bytevector');
    const port: Port = { input, open: true, cursor: 0, text: '' };
    if (binary) port.bytes = input ? Array.from(byteView(o, x)) : [];
    else if (input) port.reader = new Reader(name.startsWith('open-') ? o.text(x) : '', '<port>');
    // The wrapper moves. Keep the host state under an immutable fixnum ID.
    const id = integer(ports.size + 1);
    ports.set(id, port);
    return o.wrap('port', id);
  }
  const second = name.startsWith('write') || name === 'display' ||
    name === 'read-string' || name.startsWith('read-bytevector');
  const ref = second ? y : x;
  const port = ref !== undefined && (ref & ~0xfffffff8n) === (wrappers.get('port')! | TRUE)
    ? ports.get(o.field(ref)) : undefined;
  switch (name) {
    case 'port?': return truth(port);
    case 'input-port?': return truth(port?.input);
    case 'output-port?': return truth(port && !port.input);
    case 'input-port-open?': return truth(port?.input && port.open);
    case 'output-port-open?': return truth(port && !port.input && port.open);
    case 'binary-port?': return truth(port?.bytes);
    case 'textual-port?': return truth(port && !port.bytes);
  }
  if (!port) throw Error('expected a port');
  if (name.startsWith('close-')) { port.open = false; return FALSE; }
  if (name === 'get-output-string') return o.spelling(port.text);
  if (name === 'get-output-bytevector') return bytes(o, port.bytes!);
  if (!port.open) return o.failure('error', 'closed port');
  if (name === 'flush-output-port') return FALSE;
  if (name === 'char-ready?' || name === 'u8-ready?') return TRUE;
  if (port.reader) {
    const r = port.reader, s = r.source;
    if (name === 'read') {
      try {
        const item = r.next();
        return item ? datum(o, item) : EOF;
      } catch (err) {
        if (!(err instanceof Error) || err instanceof RangeError || err instanceof TypeError) throw err;
        return o.failure('read', err.message);
      }
    }
    if (r.pos >= s.length) return EOF;
    if (name === 'read-line') {
      const start = r.pos;
      while (r.pos < s.length && s[r.pos] !== '\r' && s[r.pos] !== '\n') r.pos++;
      const result = s.slice(start, r.pos);
      if (s[r.pos] === '\r') r.pos++;
      if (s[r.pos] === '\n') r.pos++;
      return o.spelling(result);
    }
    if (name === 'read-string') {
      const result = Array.from(s.slice(r.pos)).slice(0, index(x)).join('');
      r.pos += result.length;
      return o.spelling(result);
    }
    const cp = s.codePointAt(r.pos)!;
    if (name === 'read-char') r.pos += cp > 0xffff ? 2 : 1;
    return character(cp);
  }
  if (port.bytes) {
    const data = port.bytes;
    if (!port.input) {
      if (name === 'write-u8') data.push(index(x));
      else for (const b of byteView(o, x).slice(from ? index(from) : 0, to === undefined ? undefined : index(to))) data.push(b);
      return FALSE;
    }
    if (port.cursor >= data.length) return EOF;
    if (name === 'read-u8' || name === 'peek-u8') {
      const item = data[port.cursor];
      if (name === 'read-u8') port.cursor++;
      return integer(item);
    }
    const dest = name === 'read-bytevector!' ? byteView(o, x) : undefined;
    const start = from ? index(from) : 0, end = to === undefined ? dest?.length ?? index(x) : index(to);
    const result = data.slice(port.cursor, port.cursor + end - start);
    port.cursor += result.length;
    if (!dest) return bytes(o, result);
    dest.set(result, start);
    return integer(result.length);
  }
  if (name === 'newline') port.text += '\n';
  else if (name === 'write-char') port.text += String.fromCodePoint(Number((x & 0xffffffffn) >> 3n));
  else if (name === 'write-string') port.text += Array.from(o.text(x))
    .slice(from ? index(from) : 0, to === undefined ? undefined : index(to)).join('');
  else port.text += write(o, x, name);
  return FALSE;
}

export const portServices = new Map(operations.map(name =>
  ['%io-' + name, (o: Objects, xs: bigint) => invoke(o, name, o.items(xs))] as const));
export const portLibrary = new Map(operations.map(name => [name, `(lambda args (%check-io (%io-${name} args)))`]));
