import { artifactBytes, frameHeader, headerLength } from './artifact.ts';
import { integerValue } from './bounds.ts';
import type { FileSystem } from './file-system.ts';
import type { Word } from './heap.ts';
import { options } from './path-operations.ts';
import { namestring, pathname, type Path } from './pathnames.ts';
import { accessFile, streamError, type ByteFile } from './stream-file.ts';
import type { Streams } from './streams.ts';
import { CompiledFile } from './unit.ts';
import { fileFormat } from './unit-wire.ts';

export type FileContext = { file: string; path: Word; truename: Word; print: boolean };
export interface FileRuntime {
  compile(info: FileContext, source: string, save: (file: CompiledFile) => Word): Word[];
  load(info: FileContext, source: string | Word | CompiledFile): void;
}

type PathAccess = {
  merged(x: Word): Path;
  physical(p: Path): Path;
  compilePath(x: Word, output?: Word): Path;
  access<T>(path: Path, operation: (fs: FileSystem, path: string[], canonical: Path) => T): T;
  error(path: Path, message: string): never;
};

const utf8 = new TextDecoder('utf-8', { fatal: true });
const magic = new TextEncoder().encode('CTK-FASL/');

export function readBytes(handle: ByteFile, start = 0) {
  const size = handle.size();
  if (!Number.isSafeInteger(size) || size < start || size - start > artifactBytes)
    throw Error('file byte limit exceeded');
  const bytes = new Uint8Array(size - start);
  for (let pos = 0; pos < bytes.length;) {
    const count = handle.read(start + pos, bytes.subarray(pos));
    if (!Number.isSafeInteger(count) || count <= 0 || count > bytes.length - pos)
      throw Error('incomplete file read');
    pos += count;
  }
  if (handle.size() !== size) throw Error('file size changed during read');
  return bytes;
}

let serial = 0;
// Destination and temporary are siblings. Exclusive creation arbitrates
// identical serial numbers in independent processes. Never replace an
// unrelated temporary left by a previous writer.
export function publish(fs: FileSystem, path: string[], bytes: Uint8Array) {
  if (bytes.length > artifactBytes) throw Error('compiled file byte limit exceeded');
  const dir = path.slice(0, -1);
  for (;;) {
    const name = '.ctk-compile-' + ++serial + '.tmp';
    if (name === path[path.length - 1]) continue;
    const temp = [...dir, name];
    const out = fs.open(temp, { input: false, output: true, exists: null, missing: 'CREATE' });
    if (!out) {
      if (!fs.stat(temp)) throw Error('cannot create temporary compiled file');
      continue;
    }
    let closing = false;
    try {
      out.write(0, bytes);
      if (out.size() !== bytes.length) throw Error('incomplete compiled file write');
      out.finish();
      closing = true;
      out.close(false);
      fs.rename(temp, path);
      return;
    } catch (cause) {
      // Until close the provider can check the identity of a created
      // handle on abort. A failed close or rename can leave a closed temporary.
      if (!closing) out.close(true);
      else if (fs.stat(temp)) fs.remove(temp);
      throw cause;
    }
  }
}

/** A borrowed stream need not be seekable. Let READ-SEQUENCE perform
 * dispatch and keep Lisp calls outside the host file error translator. */
function streamBytes(io: Streams, stream: Word) {
  const { world: w, machine: m } = io, h = w.heap;
  return h.scope(keep => {
    // Balance the maximum scratch words and the number of full-block
    // reads at the artifact limit. A short read can require further calls.
    const block = Math.ceil(Math.sqrt(artifactBytes));
    const buffer = keep(h.filled('octet-vector', block, 0n));
    function read(n: number) {
      const [end = w.nil] = m.call(w.cl('READ-SEQUENCE'), [buffer, stream, w.keyword('END'), h.integer(BigInt(n))]);
      const count = Number(integerValue(w, end));
      if (count < 0 || count > n) streamError(stream, 'invalid compiled file read count');
      return count;
    }
    function fill(bytes: Uint8Array, at: number) {
      while (at < bytes.length) {
        const n = read(Math.min(block, bytes.length - at));
        if (!n) streamError(stream, 'incomplete compiled file read');
        for (let i = 0; i < n; i++) bytes[at++] = Number(h.integerValue(h.get(buffer, i)));
      }
    }
    const header = new Uint8Array(headerLength(fileFormat));
    fill(header, 0);
    const { total } = accessFile(stream, () => frameHeader(fileFormat, header));
    const bytes = new Uint8Array(total);
    bytes.set(header);
    fill(bytes, header.length);
    if (read(1)) streamError(stream, 'wrong artifact length');
    return bytes;
  });
}

/** Pathname-based operations own their handles. A supplied stream keeps its
 * cursor and lifetime. Only provider and decoding operations translate host
 * failures into Lisp conditions. Lisp execution can cross this boundary. */
export function installFileLoader(io: Streams, runtime: FileRuntime, path: PathAccess) {
  const { world: w, machine: m } = io, { heap: h, nil } = w;
  const report = (enabled: boolean, line: string) => {
    if (enabled) io.write(io.output(), '; ' + line + '\n');
  };
  function settings(op: 'COMPILE' | 'LOAD', args: Word[]) {
    const opt = options(w, args, 1, ['PRINT', 'VERBOSE', 'EXTERNAL-FORMAT',
      op === 'LOAD' ? 'IF-DOES-NOT-EXIST' : 'OUTPUT-FILE']);
    const control = (key: string) => (opt(key) ?? m.value(w.cl('*' + op + '-' + key + '*'))) !== nil;
    return { opt, print: control('PRINT'), verbose: control('VERBOSE') };
  }

  function open(p: Path, optional: boolean) {
    return path.access(p, (fs, coords, canonical) => {
      const handle = fs.open(coords, { input: true, output: false, exists: null, missing: optional ? null : 'ERROR' });
      if (!handle) {
        if (optional) return;
        throw Error('file does not exist');
      }
      try { return { bytes: readBytes(handle), canonical }; }
      finally { handle.close(false); }
    });
  }

  function decode<T>(p: Path, body: () => T) {
    try { return body(); }
    catch (e) { path.error(p, namestring(p) + ': ' + (e instanceof Error ? e.message : String(e))); }
  }

  m.define('COMPILE-FILE', [1], args => h.scope(keep => {
    const { opt, print, verbose } = settings('COMPILE', args);
    io.layout(undefined, opt('EXTERNAL-FORMAT'));
    const original = path.merged(args[0]), source = path.physical(original);
    const output = path.physical(path.compilePath(args[0], opt('OUTPUT-FILE')));
    const { bytes, canonical } = open(source, false)!;
    const text = decode(source, () => utf8.decode(bytes));
    const info = { file: namestring(original), path: keep(pathname(w, original)),
      truename: keep(pathname(w, canonical)), print };
    report(verbose, 'Compiling ' + info.file);
    return runtime.compile(info, text, unit => {
      const dest = path.access(output, (fs, coords, canonical) => {
        publish(fs, coords, unit.encode());
        return canonical;
      });
      report(verbose, 'Wrote ' + namestring(dest));
      return pathname(w, dest);
    });
  }));

  m.define('LOAD', [1], args => h.scope(keep => {
    const { opt, print, verbose } = settings('LOAD', args), x = args[0];
    let input: string | Word | CompiledFile, info: FileContext;
    if (io.isStream(x)) {
      io.require(x, 'input');
      const file = io.file(x), original = file ? path.merged(x) : undefined;
      info = { file: original ? namestring(original) : '<stream>', print,
        path: original ? keep(pathname(w, original)) : nil, truename: file?.truename ?? nil };
      const element = w.types.streamElement(keep(io.element(x)));
      if (element && element !== 'character') {
        if (element.bits !== 8n || element.signed) streamError(x, 'compiled file requires unsigned octets');
        const bytes = file ? accessFile(x, () => readBytes(file.handle, io.position(x)!)) : streamBytes(io, x);
        if (file) io.seek(x, 'end');
        input = accessFile(x, () => CompiledFile.decode(bytes));
      } else input = x;
    } else {
      const original = path.merged(x), p = path.physical(original);
      const found = open(p, opt('IF-DOES-NOT-EXIST') === nil);
      if (!found) return [nil];
      const { bytes, canonical } = found;
      info = { file: namestring(original), print,
        path: keep(pathname(w, original)), truename: keep(pathname(w, canonical)) };
      if ((typeof p.type === 'string' && p.type.toLowerCase() === 'ctkfasl') || magic.every((byte, i) => bytes[i] === byte)) {
        input = decode(p, () => CompiledFile.decode(bytes));
      } else {
        io.layout(undefined, opt('EXTERNAL-FORMAT'));
        input = decode(p, () => utf8.decode(bytes));
      }
    }
    report(verbose, 'Loading ' + info.file);
    runtime.load(info, input);
    report(verbose, 'Loaded ' + info.file);
    return [w.t];
  }));
}
