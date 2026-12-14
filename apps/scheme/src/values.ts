// Integers use two low bits. Heap references can use three because the
// allocator advances by whole 8-byte words. Remaining immediates end in 10.
export const FALSE = 2n, TRUE = 6n, EMPTY = 10n;
export const SYMBOL = 2n, STRING = 5n, MUTABLE_STRING = (1n << 32n) | STRING;
export const CLOSURE = 1n, PAIR = 3n, REAL = 7n;
// Addresses fit in 32 bits. Extension objects share low bits 110 with
// true, but have a nonzero kind in the upper half of the word.
export const wrappers = new Map([['record', 4n << 32n], ['multiple', 5n << 32n], ['promise', 6n << 32n], ['big', 7n << 32n], ['ratio', 8n << 32n], ['rect', 9n << 32n], ['port', 10n << 32n],
  ['condition', 12n << 32n], ['failure', 13n << 32n]]);
export const EOF = (11n << 32n) | TRUE;
export const CHARACTER = 3n << 32n;
export const characterNames = new Map<string, number>([
  ['alarm', 7], ['backspace', 8], ['delete', 127], ['escape', 27], ['newline', 10],
  ['null', 0], ['return', 13], ['space', 32], ['tab', 9],
]);
export const VECTOR = 1n << 32n, BYTES = 2n << 32n;
export const WORD = 8;
export const word = (index: number) => ({ offset: index * WORD, align: 3 });

/** Decode a result before the next invocation resets the arena. Pairs and
 * interned data use Scheme write syntax, including dotted tails. */
export function decode(value: bigint, memory?: DataView, preserveInexact = false): number | boolean | string {
  const seen = new Set<bigint>();
  function read(x: bigint): number | boolean | string {
    if (x === FALSE || x === TRUE) return x === TRUE;
    if ((x & 3n) === 0n) return Number(x >> 2n);
    if (x === EMPTY) return '()';
    if (x === EOF) return '#<eof>';
    if ((x & 7n) === CLOSURE) return '#<procedure>';
    if (!memory) throw Error('expected result memory');
    const tag = x & 7n;
    if (tag === SYMBOL || tag === STRING) {
      if (tag === STRING && x >= MUTABLE_STRING)
        return read(memory.getBigInt64(Number(x - MUTABLE_STRING), true));
      const address = Number(x - tag);
      const n = memory.getUint32(address + 4, true);
      const text = new TextDecoder().decode(new Uint8Array(memory.buffer, memory.byteOffset + address + WORD, n));
      return tag === SYMBOL ? text : JSON.stringify(text);
    }
    if (tag === TRUE) {
      const kind = x & ~0xffffffffn;
      if (kind === wrappers.get('rect')) {
        const parts = memory.getBigInt64(Number(x & 0xfffffff8n), true);
        const base = Number(parts - PAIR);
        const component = (offset: number) => {
          const raw = memory!.getBigInt64(base + offset, true);
          if ((raw & 7n) !== REAL) return show(read(raw));
          return realText(memory!.getFloat64(Number(raw - REAL), true));
        };
        const a = component(0), b = component(WORD);
        return a + (b === '1' ? '+' : b === '-1' ? '-' : /^[+-]/.test(b) ? b : '+' + b) + 'i';
      }
      if (kind === wrappers.get('ratio')) {
        const parts = memory.getBigInt64(Number(x & 0xfffffff8n), true);
        const base = Number(parts - PAIR);
        return show(read(memory.getBigInt64(base, true))) + '/' + show(read(memory.getBigInt64(base + WORD, true)));
      }
      if (kind === wrappers.get('big')) {
        const field = (ref: bigint, offset: number) =>
          memory!.getBigInt64(Number(ref & 0xfffffff8n) + offset * WORD, true);
        const data = field(x, 0);
        let n = 0n, place = 1n;
        for (let xs = field(data, 1); xs !== EMPTY; xs = field(xs, 1)) {
          n += (field(xs, 0) >> 2n) * place;
          place <<= 15n;
        }
        if (field(data, 0) === TRUE) n = -n;
        return Number.isSafeInteger(Number(n)) ? Number(n) : String(n);
      }
      for (const [name, id] of wrappers) if (id === kind) return '#<' + name + '>';
      if (kind === CHARACTER) {
        const code = Number((x & 0xffffffffn) >> 3n);
        const name = [...characterNames].find(([, value]) => value === code)?.[0];
        return '#\\' + (name ?? String.fromCodePoint(code));
      }
      if (kind !== VECTOR && kind !== BYTES) throw Error('invalid Scheme object');
      if (seen.has(x)) throw Error('cannot print a cyclic vector');
      seen.add(x);
      const address = Number((x - tag) & 0xffffffffn), n = memory.getUint32(address, true);
      const items: string[] = [];
      for (let j = 0; j < n; j++) items.push(kind === BYTES
        ? String(memory.getUint8(address + WORD + j))
        : show(read(memory.getBigInt64(address + WORD * (j + 1), true))));
      seen.delete(x);
      return (kind === BYTES ? '#u8(' : '#(') + items.join(' ') + ')';
    }
    if ((x & 7n) === REAL) {
      const n = memory.getFloat64(Number(x - REAL), true);
      if (preserveInexact && x !== value && Number.isInteger(n) && !String(n).includes('e'))
        return Object.is(n, -0) ? '-0.0' : n + '.0';
      return n;
    }
    if ((x & 7n) !== PAIR) throw Error('invalid Scheme result');
    const items: string[] = [], path: bigint[] = [];
    while ((x & 7n) === PAIR) {
      if (seen.has(x)) throw Error('cannot print a cyclic pair');
      seen.add(x);
      path.push(x);
      const base = Number(x - PAIR);
      items.push(show(read(memory.getBigInt64(base, true))));
      x = memory.getBigInt64(base + WORD, true);
    }
    if (x !== EMPTY) items.push('.', show(read(x)));
    for (const cell of path) seen.delete(cell);
    return '(' + items.join(' ') + ')';
  }
  return read(value);
}

export function realText(value: number) {
  if (Number.isNaN(value)) return '+nan.0';
  if (!Number.isFinite(value)) return value < 0 ? '-inf.0' : '+inf.0';
  if (Object.is(value, -0)) return '-0.0';
  const [mantissa, exponent] = String(value).split('e');
  return (mantissa.includes('.') ? mantissa : mantissa + '.0') + (exponent ? 'e' + exponent : '');
}

export function show(value: number | string | boolean) {
  return typeof value === 'boolean' ? value ? '#t' : '#f' : String(value);
}
