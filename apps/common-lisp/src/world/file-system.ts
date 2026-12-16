import type { MemDir, MemFile, MemFS } from '@go-go-golems/ctk-run/wasi';
import type { ByteFile } from './stream-file.ts';
import { storageLengthLimit } from './heap.ts';

export type FileRequest = {
  input: boolean; output: boolean;
  exists: 'ERROR' | 'APPEND' | 'OVERWRITE' | 'NEW-VERSION' | 'RENAME' | 'RENAME-AND-DELETE' | 'SUPERSEDE' | null;
  missing: 'CREATE' | 'ERROR' | null;
};
export type FileInfo = { directory: boolean; modified?: number; author?: string };

/** Root-relative components. Times are Unix milliseconds. An installed
 * provider belongs to the host. Streams own each returned byte handle. */
export interface FileSystem {
  open(path: string[], request: FileRequest): ByteFile | undefined;
  stat(path: string[]): FileInfo | undefined;
  entries(path: string[]): string[];
  mkdir(path: string[]): boolean;
  rename(from: string[], to: string[]): void;
  remove(path: string[]): void;
  close(): void;
}

export function segment(s: string) {
  if (typeof s !== 'string' || !s || s === '.' || s === '..' || /[\/\0\ud800-\udfff]/u.test(s))
    throw Error('invalid file path component');
  return s;
}

export function extent(at: number, length: number) {
  if (!Number.isSafeInteger(at) || at < 0 || !Number.isSafeInteger(at + length))
    throw Error('invalid byte position');
  return at + length;
}

export function action(r: FileRequest, exists: boolean) {
  if (!exists) {
    if (r.missing === 'ERROR') throw Error('file does not exist');
    return r.missing ? 'create' : undefined;
  }
  if (!r.output) return 'direct';
  switch (r.exists) {
    case null: return;
    case 'ERROR': throw Error('file already exists');
    case 'APPEND': case 'OVERWRITE': return 'direct';
    case 'RENAME': return 'backup';
    default: return 'replace'; // unversioned host, including :NEW-VERSION
  }
}

/** Use the existing WASI directory nodes so changes are visible to both
 * consumers. File handles retain their inode independently of its name. */
export function memoryFiles(fs: MemFS): FileSystem {
  let closed = false;
  const times = new WeakMap<MemFile, number>();
  function directory(path: string[], create = false): MemDir | undefined {
    if (closed) throw Error('file system closed');
    let current = fs.root;
    for (const name of path) {
      const e = current.entries.get(segment(name));
      if (!e) {
        if (!create) return;
        const child: MemDir = { kind: 'dir', parent: current, ino: fs.ino(), entries: new Map() };
        current.entries.set(name, child);
        current = child;
      } else if (e.kind === 'dir') current = e;
      else throw Error('expected a directory');
    }
    return current;
  }
  function parent(path: string[], allowMissing = false) {
    const name = segment(path[path.length - 1]);
    const dir = directory(path.slice(0, -1));
    if (!dir) {
      if (allowMissing) return;
      throw Error('directory does not exist');
    }
    const old = dir.entries.get(name);
    if (old?.kind === 'dir') throw Error('expected a regular file');
    return { name, dir, old };
  }
  return {
    close() { closed = true; },
    stat(path) {
      const node = path.length ? directory(path.slice(0, -1))?.entries.get(segment(path[path.length - 1])) : directory([]);
      if (node) return node.kind === 'dir' ? { directory: true } : { directory: false, modified: times.get(node) };
    },
    entries(path) {
      const dir = directory(path);
      if (!dir) throw Error('directory does not exist');
      return [...dir.entries.keys()].map(segment).sort();
    },
    mkdir(path) {
      path.forEach(segment);
      if (directory(path)) return false;
      directory(path, true);
      return true;
    },
    rename(from, to) {
      const source = parent(from)!, dest = parent(to)!;
      if (!source.old) throw Error('file does not exist');
      if (source.dir === dest.dir && source.name === dest.name) return;
      dest.dir.entries.set(dest.name, source.old);
      source.dir.entries.delete(source.name);
    },
    remove(path) {
      const { dir, name } = parent(path)!;
      if (!dir.entries.delete(name)) throw Error('file does not exist');
    },
    open(path, request) {
      const owner = parent(path, request.missing === null);
      if (!owner) return;
      const { old, name, dir } = owner, mode = action(request, !!old);
      if (!mode) return;
      const file: MemFile = mode === 'direct' ? old! :
        { kind: 'file', data: new Uint8Array(0), size: 0, ino: fs.ino() };
      if (mode !== 'direct') times.set(file, Date.now());
      if (mode === 'create') dir.entries.set(name, file);
      let live = true;
      const check = () => { if (!live) throw Error('closed file'); };
      return {
        size() { check(); return file.size; },
        read(at, target) {
          check();
          if (!request.input) throw Error('file is not open for input');
          const end = Math.min(extent(at, target.length), file.size);
          target.set(file.data.subarray(at, end));
          return Math.max(0, end - at);
        },
        write(at, bytes) {
          check();
          if (!request.output) throw Error('file is not open for output');
          const end = extent(at, bytes.length);
          if (!bytes.length) return;
          if (end >= storageLengthLimit) throw Error('memory file exceeds storage limit');
          if (end > file.data.length) {
            const data = new Uint8Array(Math.max(end, Math.min(storageLengthLimit - 1, 2 * file.data.length)));
            data.set(file.data.subarray(0, file.size));
            file.data = data;
          }
          if (at > file.size) file.data.fill(0, file.size, at);
          file.data.set(bytes, at);
          file.size = Math.max(file.size, end);
          times.set(file, Date.now());
        },
        finish: check,
        close(abort) {
          if (!live) return;
          live = false;
          if (abort) {
            if (mode === 'create' && dir.entries.get(name) === file) dir.entries.delete(name);
          } else if (mode === 'backup' || mode === 'replace') {
            if (dir.entries.get(name) !== old) throw Error('file changed during replacement');
            if (mode === 'backup') {
              let backup = name + '~';
              while (dir.entries.has(backup)) backup += '~';
              dir.entries.set(backup, old!);
            }
            dir.entries.set(name, file);
          }
        },
      };
    },
  };
}
