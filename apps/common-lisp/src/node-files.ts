import { closeSync, constants as f, fstatSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, readdirSync, readSync, renameSync, unlinkSync, writeSync, type Stats } from 'node:fs';
import { action, extent, segment, type FileSystem } from './world/file-system.ts';

const directoryFlags = f.O_RDONLY | f.O_DIRECTORY | f.O_NOFOLLOW;
const exclusive = f.O_CREAT | f.O_EXCL;
const ref = (fd: number) => '/proc/self/fd/' + fd;
const missing = (e: unknown) => (e as NodeJS.ErrnoException).code === 'ENOENT';
function inspect(path: string) {
  try { return lstatSync(path); }
  catch (e) { if (!missing(e)) throw e; }
}
const acceptable = (s: Stats) => s.isFile() && s.nlink === 1;
function regular(path: string) {
  const s = inspect(path);
  if (s && !acceptable(s)) throw Error('expected a regular file without aliases');
  return s;
}
function same(a: Stats | undefined, b: Stats) {
  return a?.dev === b.dev && a.ino === b.ino;
}

/** Linux, procfs, trusted directory root and regular files only. The host
 * controls mounts, hard links and the root's ancestors. Never traverse a
 * user-selected directory by appending multiple components to a pathname. */
export function nodeFiles(root: string): FileSystem {
  if (!root.startsWith('/')) throw Error('expected an absolute provider root');
  const base = openSync(root, directoryFlags);
  let closed = false, serial = 0;
  function walk(path: string[], create = false) {
    if (closed) throw Error('file system closed');
    path.forEach(segment);
    let fd = openSync(ref(base) + '/.', directoryFlags), made = false;
    try {
      for (const name of path) {
        const next = ref(fd) + '/' + name;
        if (create && !inspect(next)) {
          mkdirSync(next);
          made = true;
        }
        const child = openSync(next, directoryFlags);
        closeSync(fd);
        fd = child;
      }
      return { fd, made };
    } catch (e) { closeSync(fd); throw e; }
  }
  function parent(path: string[]) {
    const name = segment(path[path.length - 1]);
    const { fd } = walk(path.slice(0, -1));
    return { fd, target: ref(fd) + '/' + name };
  }

  return {
    close() {
      if (!closed) { closed = true; closeSync(base); }
    },
    mkdir(path) {
      const { fd, made } = walk(path, true);
      closeSync(fd);
      return made;
    },
    stat(path) {
      try {
        const { fd, target } = path.length ? parent(path) : { ...walk([]), target: '' };
        try {
          const s = target ? inspect(target) : fstatSync(fd);
          if (!s) return;
          if (!s.isDirectory() && !acceptable(s)) throw Error('unsupported file system entry');
          return { directory: s.isDirectory(), modified: s.mtimeMs, author: String(s.uid) };
        } finally { closeSync(fd); }
      } catch (e) { if (!missing(e)) throw e; }
    },
    entries(path) {
      const { fd } = walk(path);
      try {
        return readdirSync(ref(fd)).filter(name => {
          const s = inspect(ref(fd) + '/' + segment(name));
          return s && (s.isDirectory() || acceptable(s));
        }).sort();
      } finally { closeSync(fd); }
    },
    remove(path) {
      const { fd, target } = parent(path);
      try {
        if (!regular(target)) throw Error('file does not exist');
        unlinkSync(target);
      } finally { closeSync(fd); }
    },
    rename(from, to) {
      const source = parent(from);
      try {
        const dest = parent(to);
        try {
          if (!regular(source.target)) throw Error('file does not exist');
          regular(dest.target);
          renameSync(source.target, dest.target);
        } finally { closeSync(dest.fd); }
      } finally { closeSync(source.fd); }
    },
    open(path, request) {
      let owner;
      try { owner = parent(path); }
      catch (e) { if (missing(e) && request.missing === null) return; throw e; }
      const { fd: dir, target } = owner;
      let transferred = false;
      try {
        const previous = regular(target);
        const mode = action(request, !!previous);
        if (!mode) return;
        const stage = mode === 'replace' || mode === 'backup';
        let name = target;
        if (stage) do { name = ref(dir) + '/.ctk-stage-' + ++serial; } while (inspect(name));
        const access = request.output ? (request.input ? f.O_RDWR : f.O_WRONLY) : f.O_RDONLY;
        const fd = openSync(name, access | f.O_NONBLOCK | f.O_NOFOLLOW | (mode === 'direct' ? 0 : exclusive), 0o600);
        let current;
        try {
          current = fstatSync(fd);
          if (!acceptable(current) || mode === 'direct' && !same(previous, current))
            throw Error('expected the checked regular file');
        } catch (e) { closeSync(fd); throw e; }
        const opened = current;
        let live = true;
        const check = () => { if (!live) throw Error('closed file'); };
        function discard() {
          if (same(inspect(name), opened)) unlinkSync(name);
        }
        transferred = true;
        return {
          blockSize: opened.blksize,
          size() { check(); return fstatSync(fd).size; },
          read(at, bytes) {
            check();
            if (!request.input) throw Error('file is not open for input');
            extent(at, bytes.length);
            return readSync(fd, bytes, 0, bytes.length, at);
          },
          write(at, bytes) {
            check();
            if (!request.output) throw Error('file is not open for output');
            extent(at, bytes.length);
            for (let i = 0; i < bytes.length;) {
              const n = writeSync(fd, bytes, i, bytes.length - i, at + i);
              if (!n) throw Error('file write made no progress');
              i += n;
            }
          },
          finish() { check(); if (request.output) fsyncSync(fd); },
          close(abort) {
            if (!live) return;
            live = false;
            try {
              closeSync(fd);
              if (abort) {
                if (mode !== 'direct') discard();
              } else if (stage) {
                if (!same(regular(target), previous!) || !same(regular(name), opened))
                  throw Error('file changed during replacement');
                let backup = target + '~';
                if (mode === 'backup') {
                  while (inspect(backup)) backup += '~';
                  linkSync(target, backup);
                }
                try { renameSync(name, target); }
                catch (e) {
                  if (mode === 'backup' && same(inspect(backup), previous!)) unlinkSync(backup);
                  throw e;
                }
              }
            } catch (e) {
              if (stage) discard();
              throw e;
            } finally { closeSync(dir); }
          },
        };
      } finally {
        if (!transferred) closeSync(dir);
      }
    },
  };
}
