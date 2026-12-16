import { fault } from './faults.ts';
import { installFileLoader, type FileRuntime } from './file-loader.ts';
import { segment, type FileRequest, type FileSystem } from './file-system.ts';
import type { Word } from './heap.ts';
import { parseKeywords } from './keywords.ts';
import { list } from './list.ts';
import type { Machine } from './machine.ts';
import { installPathnames, options } from './path-operations.ts';
import { matches, merge, wild, wildPath } from './path-pattern.ts';
import { filename, isPathname, marked, namestring, parse, pathname, type Path } from './pathnames.ts';
import type { Streams } from './streams.ts';
import type { World } from './world.ts';

export { memoryFiles, type FileRequest, type FileSystem } from './file-system.ts';

// Resolve :UP only at the point of physical use. A provider never receives
// user-controlled separators, traversal instructions or wildcard segments.
export function coordinates(p: Path, directoriesOnly = false) {
  if (p.logical || (p.host && !marked(p.host, 'UNSPECIFIC')) || (p.device && !marked(p.device, 'UNSPECIFIC')))
    throw Error('unsupported physical host or device');
  const path: string[] = [];
  if (p.directory && p.directory !== 'UNSPECIFIC') for (const item of p.directory.parts) {
    if (marked(item, 'UP') || marked(item, 'BACK')) {
      if (!path.length) throw Error('path leaves the file system root');
      path.pop();
    } else if (typeof item === 'string' && !wild(item)) path.push(segment(item));
    else throw Error('expected a concrete directory');
  }
  if (!directoriesOnly) {
    if (wildPath(p)) throw Error('expected a non-wild pathname');
    const leaf = filename(p);
    if (leaf) path.push(segment(leaf));
  }
  return path;
}
function real(path: string[], directory: boolean) {
  return parse('/' + path.join('/') + (directory && path.length ? '/' : ''));
}

function listing(fs: FileSystem, p: Path): Path[] {
  if (!wildPath(p)) {
    const path = coordinates(p), info = fs.stat(path);
    return info ? [real(path, info.directory)] : [];
  }
  // Descend only as far as the pattern requires, starting at the literal
  // prefix. A missing directory pattern denotes the current directory.
  const dirs = p.directory && p.directory !== 'UNSPECIFIC' ? p.directory.parts : [];
  const first = dirs.findIndex(wild), prefix = first < 0 ? dirs.length : first;
  const base = coordinates({ ...p, directory: { absolute: true, parts: dirs.slice(0, prefix) } }, true);
  if (!fs.stat(base)?.directory) return [];
  const suffix = dirs.slice(prefix);
  const recursive = suffix.some(x => marked(x, 'WILD-INFERIORS'));
  const pattern = { ...p, directory: { absolute: true, parts: [...base, ...suffix] } };
  const pending = [base], result: Path[] = [];
  while (pending.length) {
    const current = pending.pop()!;
    if (!p.name && !p.type) {
      const dir = real(current, true);
      if (matches(dir, pattern)) result.push(dir);
    }
    for (const name of fs.entries(current)) {
      const child = [...current, segment(name)], info = fs.stat(child);
      if (!info) continue;
      if (info.directory) {
        if (recursive || current.length < base.length + suffix.length) pending.push(child);
      } else if (p.name || p.type) {
        const file = real(child, false);
        if (matches(file, pattern)) result.push(file);
      }
    }
  }
  return result;
}

export class Paths {
  private provider?: FileSystem;
  readonly installCompiler: (runtime: FileRuntime) => void;
  readonly compilePath: (input: Word, output?: Word) => Path;
  files(provider?: FileSystem) { this.provider = provider; }

  constructor(w: World, machine: Machine, io: Streams) {
    const { of, defaults, physical } = installPathnames(w, machine, io);
    const h = w.heap, nil = w.nil;
    for (const name of ['*LOAD-PATHNAME*','*LOAD-TRUENAME*','*LOAD-VERBOSE*','*LOAD-PRINT*',
      '*COMPILE-FILE-PATHNAME*','*COMPILE-FILE-TRUENAME*','*COMPILE-VERBOSE*','*COMPILE-PRINT*']) {
      const symbol = w.symbol(w.cl(name));
      symbol.special = true;
      if (!symbol.value.bound) symbol.value.set(nil);
    }
    // Path selection is independent of filesystem access. A closed file
    // stream still designates its original path, just as for MERGE-PATHNAMES.
    this.compilePath = (input, output) => {
      const source = merge(of(input), defaults());
      const dest = output === undefined ? undefined : of(output);
      const base = source.logical && dest && !dest.logical ? physical(source) : source;
      const target = { ...base, type: (dest?.logical ?? base.logical) ? 'CTKFASL' : 'ctkfasl' };
      return dest ? merge(dest, target) : target;
    };
    machine.define('COMPILE-FILE-PATHNAME', [1], args => {
      const output = parseKeywords(w, args, 1, [], true).get(w.keyword('OUTPUT-FILE'));
      return [pathname(w, this.compilePath(args[0], output))];
    });
    const resolve = (x: Word) => physical(merge(of(x), defaults()));
    function error(p: Path, message: string): never {
      fault(message, 'FILE-ERROR', { PATHNAME: pathname(w, p) });
    }
    const access = <T>(p: Path, body: (fs: FileSystem) => T): T => {
      if (!this.provider) error(p, 'no file system installed');
      try { return body(this.provider); }
      catch (e) { error(p, e instanceof Error ? e.message : String(e)); }
    };
    this.installCompiler = runtime => installFileLoader(io, runtime, {
      merged: x => merge(of(x), defaults()), physical, compilePath: this.compilePath,
      access: (p, body) => access(p, fs => {
        if (!filename(p)) throw Error('expected a file name');
        const path = coordinates(p);
        return body(fs, path, real(path, false));
      }),
      error,
    });
    function choice<T extends string>(x: Word | undefined, keys: readonly T[], fallback: T | null): T | null {
      if (x === undefined) return fallback;
      if (x === nil) return null;
      const key = keys.find(k => w.keyword(k) === x);
      if (!key) fault('invalid OPEN option');
      return key;
    }
    machine.define('OPEN', [1], args => h.scope(keep => {
      const x = args[0], opt = options(w, args, 1,
        ['DIRECTION', 'ELEMENT-TYPE', 'EXTERNAL-FORMAT', 'IF-EXISTS', 'IF-DOES-NOT-EXIST']);
      const dir = choice(opt('DIRECTION'), ['INPUT', 'OUTPUT', 'IO', 'PROBE'], 'INPUT');
      if (dir === null) fault('invalid OPEN direction');
      const input = dir !== 'OUTPUT', output = dir === 'OUTPUT' || dir === 'IO';
      const original = of(x), p = physical(merge(original, defaults()));
      const exists = choice(opt('IF-EXISTS'),
        ['ERROR', 'NEW-VERSION', 'RENAME', 'RENAME-AND-DELETE', 'OVERWRITE', 'APPEND', 'SUPERSEDE'],
        marked(p.version, 'NEWEST') ? 'NEW-VERSION' : 'ERROR');
      const missing = choice(opt('IF-DOES-NOT-EXIST'), ['ERROR', 'CREATE'],
        dir === 'PROBE' ? null : !output || exists === 'OVERWRITE' || exists === 'APPEND' ? 'ERROR' : 'CREATE');
      const request: FileRequest = { input, output, exists, missing };
      const layout = io.layout(opt('ELEMENT-TYPE'), opt('EXTERNAL-FORMAT'));
      keep(layout.element);
      const path = keep(isPathname(w, x) ? x : pathname(w, original));
      const coords = access(p, () => coordinates(p));
      if (!filename(p)) error(p, 'expected a file name');
      const truename = keep(pathname(w, real(coords, false)));
      const handle = access(p, fs => fs.open(coords, request));
      if (!handle) return [nil];
      const stream = keep(io.open({ ...layout, input, output, path, truename, handle, append: output && exists === 'APPEND' }));
      if (dir === 'PROBE') io.close(stream);
      return [stream];
    }));
    // Unix time starts 70 years and 17 leap days after Universal Time.
    const universal = (ms: number) => h.integer(BigInt(Math.floor(ms / 1000)) + 2208988800n);
    machine.define('GET-UNIVERSAL-TIME', 0, () => [universal(Date.now())]);
    for (const name of ['TRUENAME', 'PROBE-FILE', 'FILE-WRITE-DATE', 'FILE-AUTHOR']) {
      machine.define(name, 1, ([x]) => {
        if (name === 'TRUENAME') {
          const file = io.file(x);
          if (file) return [file.truename];
        }
        const p = resolve(x), path = access(p, () => coordinates(p)), info = access(p, fs => fs.stat(path));
        if (!info) {
          if (name === 'PROBE-FILE') return [nil];
          error(p, 'file does not exist');
        }
        if (name === 'FILE-AUTHOR') return [info.author === undefined ? nil : h.string(info.author)];
        if (name === 'FILE-WRITE-DATE') return [info.modified === undefined ? nil : universal(info.modified)];
        return [pathname(w, real(path, info.directory))];
      });
    }
    machine.define('DIRECTORY', [1], args => h.scope(keep => {
      options(w, args, 1, []);
      const p = resolve(args[0]), results = access(p, fs => listing(fs, p));
      return [list(h, results.map(result => keep(pathname(w, result))))];
    }));
    machine.define('ENSURE-DIRECTORIES-EXIST', [1], args => {
      const opt = options(w, args, 1, ['VERBOSE']), p = resolve(args[0]);
      const made = access(p, fs => fs.mkdir(coordinates(p, true)));
      if (made && (opt('VERBOSE') ?? nil) !== nil) io.write(io.output(), 'Created directories for ' + namestring(p) + '\n');
      return [args[0], made ? w.t : nil];
    });
    machine.define('DELETE-FILE', 1, ([x]) => {
      const p = resolve(x);
      if (!filename(p)) error(p, 'expected a file name');
      access(p, fs => fs.remove(coordinates(p)));
      return [w.t];
    });
    machine.define('RENAME-FILE', 2, ([x, y]) => h.scope(keep => {
      const source = merge(of(x), defaults()), target = merge(of(y), source);
      const from = physical(source), to = physical(target);
      if (!filename(from) || !filename(to)) error(from, 'expected a file name');
      const a = access(from, () => coordinates(from)), b = access(to, () => coordinates(to));
      const old = keep(pathname(w, real(a, false))), next = keep(pathname(w, real(b, false)));
      const dest = keep(pathname(w, target));
      access(from, fs => fs.rename(a, b));
      return [dest, old, next];
    }));
  }
}
