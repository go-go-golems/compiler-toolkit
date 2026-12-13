// wasi-host.ts — a WASI preview1 host: the functions of `wasi_snapshot_preview1` that ctk-c's C library imports
// (arguments, environment, fd_write, fd_read, proc_exit, clocks, and the file calls over an in-memory file system),
// bound to any linear memory. No imports but types, and node-free: output goes to a callback, input comes from a byte
// array, the clock from a callback, files from a MemFS. The interpreter (interp.ts's runWasi), apps/c's RV32 emulator
// (src/run/rv32emu.ts), V8 (apps/c's realworld/run.ts and apps/js's engines.ts, jsImports) and the browser (CTK-019's
// Doom, the workbench's workers) all use it. Exported as @go-go-golems/ctk-run/wasi (CTK-JS-009: it was apps/c's).
//
// The file system (CTK-011): when the options give a MemFS, it is preopened as fd 3 under the name "/", and the file
// calls (path_open, fd_read/fd_write/fd_seek/fd_close on files, fd_readdir, path_filestat_get, path_unlink_file,
// path_rename, path_create_directory, …) work on it. Paths are relative to a directory descriptor, as WASI wants
// them: an absolute path, or a `..` that would leave the directory the path starts from, is refused with
// ENOTCAPABLE, so a program sees nothing but the MemFS. Without a MemFS there is no preopened directory.

import type { Profile, ProfileLayout } from './profile.ts';
import type { FuncType, ValType } from '@go-go-golems/ctk-mid';
import type { Instance } from '../runtime.ts';

/** WASI errno values (preview1) */
export const ERRNO = {
  success: 0,
  acces: 2,
  badf: 8,
  exist: 20,
  fault: 21,
  inval: 28,
  io: 29,
  isdir: 31,
  noent: 44,
  nosys: 52,
  notdir: 54,
  ilseq: 25,
  notempty: 55,
  notsock: 57,
  notsup: 58,
  perm: 63,
  spipe: 70,
  notcapable: 76,
} as const;

/** thrown by proc_exit; runWasi turns it into the exit code */
export class WasiExit {
  declare code: number;
  constructor(code: number) {
    this.code = code;
  }
}

// ------------------------------------------------------------------ the in-memory file system
/** a file: its bytes are data[0, size) (data may be longer, to grow in place) */
export interface MemFile {
  kind: 'file';
  data: Uint8Array;
  size: number;
  ino: number;
}
/** a directory: its entries by name (names are byte strings, one char per byte); the root's parent is itself */
export interface MemDir {
  kind: 'dir';
  entries: Map<string, MemNode>;
  parent: MemDir;
  ino: number;
}
export type MemNode = MemFile | MemDir;

/** an in-memory file system, given to a WASI host as its preopened directory "/" */
export interface MemFS {
  root: MemDir;
  /** a new inode number */
  ino(): number;
  /** every file, by its path from the root ('dir/name'), with its contents (a copy) */
  files(): Map<string, Uint8Array>;
  /** every directory but the root, by its path from the root */
  dirs(): string[];
  /** the contents of the file at `path` (from the root, '/' between names), or null */
  read(path: string): Uint8Array | null;
  /** create or replace the file at `path`, and the directories on the way */
  write(path: string, data: Uint8Array | string): void;
  /** create the directory at `path` and those on the way (nothing when it exists) */
  mkdir(path: string): void;
}

const bytesOf = (data: Uint8Array | string): Uint8Array => {
  if (typeof data !== 'string') return data.slice();
  const b = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) b[i] = data.charCodeAt(i) & 0xff;
  return b;
};

/** a MemFS holding `files` (path from the root → contents; a string is taken as Latin-1, one byte per char) */
export function memFS(files: Record<string, Uint8Array | string> = {}): MemFS {
  let next = 1;
  const root: MemDir = { kind: 'dir', entries: new Map(), parent: null as unknown as MemDir, ino: next++ };
  root.parent = root;
  const names = (path: string) => path.split('/').filter(c => c && c !== '.');
  const dirAt = (parts: string[], create: boolean): MemDir | null => {
    let d = root;
    for (const c of parts) {
      let e = d.entries.get(c);
      if (!e && create) d.entries.set(c, (e = { kind: 'dir', entries: new Map(), parent: d, ino: next++ }));
      if (!e || e.kind !== 'dir') return null;
      d = e;
    }
    return d;
  };
  const fs: MemFS = {
    root,
    ino: () => next++,
    files() {
      const out = new Map<string, Uint8Array>();
      const walk = (d: MemDir, at: string) => {
        for (const [name, e] of [...d.entries].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)))
          if (e.kind === 'file') out.set(at + name, e.data.slice(0, e.size));
          else walk(e, `${at}${name}/`);
      };
      walk(root, '');
      return out;
    },
    dirs() {
      const out: string[] = [];
      const walk = (d: MemDir, at: string) => {
        for (const [name, e] of d.entries)
          if (e.kind === 'dir') {
            out.push(at + name);
            walk(e, `${at}${name}/`);
          }
      };
      walk(root, '');
      return out.sort();
    },
    read(path) {
      const parts = names(path);
      const d = dirAt(parts.slice(0, -1), false);
      const f = d?.entries.get(parts[parts.length - 1] ?? '');
      return f && f.kind === 'file' ? f.data.slice(0, f.size) : null;
    },
    write(path, data) {
      const parts = names(path);
      const d = dirAt(parts.slice(0, -1), true);
      if (!d || !parts.length) throw new Error(`memFS: cannot write ${path}`);
      const b = bytesOf(data);
      d.entries.set(parts[parts.length - 1], { kind: 'file', data: b, size: b.length, ino: next++ });
    },
    mkdir(path) {
      if (!dirAt(names(path), true)) throw new Error(`memFS: cannot make the directory ${path}`);
    },
  };
  for (const [path, data] of Object.entries(files)) fs.write(path, data);
  return fs;
}

export interface WasiOptions {
  /** argv, the program's name first */
  args?: string[];
  /** the environment, as NAME=value strings */
  env?: string[];
  /** what reading fd 0 returns, then end of file */
  stdin?: Uint8Array;
  /** where fd 1 and 2 go; when absent, runWasi collects them */
  write?: (fd: number, bytes: Uint8Array) => void;
  /** the time in nanoseconds for clock_time_get (default: performance.now(), realtime from its origin) */
  now?: (clock: number) => bigint;
  /** the file system the program sees, preopened as fd 3 named "/" (none when absent); it is changed in place */
  fs?: MemFS;
  /** the program was compiled with -fprofile (program.profile): the engine gives it its clock and the result has the
   *  profile (profile.ts) */
  profile?: ProfileLayout;
}

export interface WasiHost {
  /** the functions, by name, for a resolver of module `wasi_snapshot_preview1` */
  funcs: Record<string, { type: FuncType; f: (a: unknown[]) => unknown[] }>;
  /** connect the host to the instance's memory (after instantiation) */
  bind(inst: Instance): void;
  /** connect the host to a memory given as its bytes, for engines other than the interpreter (rv32emu.ts) */
  bindBytes(bytes: () => Uint8Array): void;
  /** the memory it is connected to, as bytes */
  memory(): Uint8Array;
}

const enc = new TextEncoder();

/** what an open descriptor refers to: a standard stream, or a node of the MemFS with a position */
interface Desc {
  node: MemNode | null; // null: fds 0-2
  pos: number;
  read: boolean;
  write: boolean;
  append: boolean;
  /** fdflags.nonblock, kept for fd_fdstat_get */
  nonblock?: boolean;
  /** the name of a preopened directory */
  preopen?: string;
}

// path_open's flags and the rights it looks at (WASI preview1)
const O_CREAT = 1,
  O_DIRECTORY = 2,
  O_EXCL = 4,
  O_TRUNC = 8;
const FDFLAG_APPEND = 1;
const RIGHT_FD_READ = 1n << 1n,
  RIGHT_FD_WRITE = 1n << 6n,
  RIGHT_FD_READDIR = 1n << 14n,
  RIGHT_POLL = 1n << 27n,
  RIGHTS_ALL = (1n << 30n) - 1n;
const FDFLAG_NONBLOCK = 4;
// filetypes
const FT_CHAR = 2,
  FT_DIR = 3,
  FT_FILE = 4;

export function wasiHost(opts: WasiOptions): WasiHost {
  let bytes: (() => Uint8Array) | null = null;
  const mem = () => ({ u8: bytes!() });
  const view = () => new DataView(mem().u8.buffer, mem().u8.byteOffset, mem().u8.byteLength);
  const args = (opts.args ?? ['program']).map(a => enc.encode(a + '\0'));
  const env = (opts.env ?? []).map(a => enc.encode(a + '\0'));
  const stdin = opts.stdin ?? new Uint8Array(0);
  let stdinAt = 0;
  const write = opts.write ?? (() => {});
  const t = (params: ValType[], results: ValType[]): FuncType => ({ params, results });
  const n = (x: unknown) => (x as number) >>> 0;
  const fs = opts.fs ?? null;
  // the descriptors: 0-2 the standard streams, 3 the preopened root of the MemFS when there is one
  const fds = new Map<number, Desc>();
  for (const fd of [0, 1, 2]) fds.set(fd, { node: null, pos: 0, read: fd === 0, write: fd !== 0, append: false });
  if (fs) fds.set(3, { node: fs.root, pos: 0, read: true, write: false, append: false, preopen: '/' });
  const newFd = (d: Desc) => {
    let fd = 3;
    while (fds.has(fd)) fd++;
    fds.set(fd, d);
    return fd;
  };
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  /** a clock's time in ns: opts.now, else performance.now() (realtime from its origin, the others from the start) */
  const clockNs = (id: number): bigint =>
    opts.now ? opts.now(id) : BigInt(Math.round(((id === 0 ? performance.timeOrigin : 0) + performance.now()) * 1e6));
  /** the path at [p, p + len) in memory, one char per byte */
  const str = (p: number, len: number) => {
    const b = mem().u8.subarray(p, p + len);
    let s = '';
    for (const c of b) s += String.fromCharCode(c);
    return s;
  };
  /**
   * a path relative to the directory descriptor `dirfd`: the directory that holds its last name, the name ('' when the
   * path names the directory itself, as '.' or 'a/..'), and the node there, if any; or an errno. `..` may not leave
   * the directory the path starts from, and an absolute path is refused, so nothing outside `dirfd` can be named.
   */
  const lookup = (dirfd: number, path: string): { dir: MemDir; name: string; node: MemNode | undefined } | number => {
    const d = fds.get(dirfd);
    if (!d || !d.node) return ERRNO.badf;
    if (d.node.kind !== 'dir') return ERRNO.notdir;
    // WASI's paths are strings: wasmtime refuses what is not UTF-8
    try {
      utf8.decode(Uint8Array.from(path, c => c.charCodeAt(0)));
    } catch {
      return ERRNO.ilseq;
    }
    if (path.startsWith('/')) return ERRNO.notcapable;
    if (path === '' || path.includes('\0')) return ERRNO.noent;
    const parts = path.split('/').filter(c => c && c !== '.');
    let dir = d.node;
    let depth = 0;
    for (let i = 0; i < parts.length; i++) {
      const c = parts[i];
      const last = i === parts.length - 1;
      if (c === '..') {
        if (depth === 0) return ERRNO.notcapable;
        depth--;
        dir = dir.parent;
        if (last) return { dir: dir.parent, name: '', node: dir };
        continue;
      }
      const e = dir.entries.get(c);
      if (last) return { dir, name: c, node: e };
      if (!e) return ERRNO.noent;
      if (e.kind !== 'dir') return ERRNO.notdir;
      dir = e;
      depth++;
    }
    return { dir: dir.parent, name: '', node: dir };
  };
  /** a filestat (64 bytes) of `node` at p */
  const filestat = (node: MemNode | null, p: number) => {
    mem().u8.fill(0, p, p + 64);
    const v = view();
    v.setBigUint64(p + 8, BigInt(node ? node.ino : 0), true);
    v.setUint8(p + 16, !node ? FT_CHAR : node.kind === 'dir' ? FT_DIR : FT_FILE);
    v.setBigUint64(p + 24, 1n, true);
    v.setBigUint64(p + 32, BigInt(node && node.kind === 'file' ? node.size : 0), true);
  };
  /** make room for `size` bytes in a file */
  const grow = (f: MemFile, size: number) => {
    if (size <= f.data.length) return;
    const d = new Uint8Array(Math.max(size, f.data.length * 2, 256));
    d.set(f.data.subarray(0, f.size));
    f.data = d;
  };
  /** the iovecs ({buf, len}, 8 bytes each) at iovs */
  const iovecs = (iovs: number, len: number) => {
    const v = view();
    const out: [number, number][] = [];
    for (let i = 0; i < len; i++) out.push([v.getUint32(iovs + 8 * i, true), v.getUint32(iovs + 8 * i + 4, true)]);
    return out;
  };
  /** read from a file at `at` into the iovecs; returns the count */
  const readFile = (f: MemFile, at: number, iovs: number, len: number) => {
    let total = 0;
    for (const [p, l] of iovecs(iovs, len)) {
      const k = Math.max(0, Math.min(l, f.size - at));
      mem().u8.set(f.data.subarray(at, at + k), p);
      at += k;
      total += k;
      if (k < l) break;
    }
    return total;
  };
  /** write the iovecs into a file at `at`; returns the count */
  const writeFile = (f: MemFile, at: number, iovs: number, len: number) => {
    let total = 0;
    for (const [p, l] of iovecs(iovs, len)) {
      grow(f, at + l);
      if (at > f.size) f.data.fill(0, f.size, at);
      f.data.set(mem().u8.subarray(p, p + l), at);
      at += l;
      if (at > f.size) f.size = at;
      total += l;
    }
    return total;
  };
  // the sizes and the contents of a list of strings (argv or environ), as args_sizes_get/args_get want them
  const sizes = (list: Uint8Array[]) => ([pc, pb]: unknown[]) => {
    const v = view();
    v.setUint32(n(pc), list.length, true);
    v.setUint32(n(pb), list.reduce((s, a) => s + a.length, 0), true);
    return [ERRNO.success];
  };
  const contents = (list: Uint8Array[]) => ([pv, pb]: unknown[]) => {
    const v = view();
    let at = n(pb);
    list.forEach((a, i) => {
      v.setUint32(n(pv) + 4 * i, at, true);
      mem().u8.set(a, at);
      at += a.length;
    });
    return [ERRNO.success];
  };
  const I = 'i32' as const,
    L = 'i64' as const;
  const funcs: WasiHost['funcs'] = {
    args_sizes_get: { type: t([I, I], [I]), f: sizes(args) },
    args_get: { type: t([I, I], [I]), f: contents(args) },
    environ_sizes_get: { type: t([I, I], [I]), f: sizes(env) },
    environ_get: { type: t([I, I], [I]), f: contents(env) },
    fd_write: {
      type: t([I, I, I, I], [I]),
      f: ([fd, iovs, len, pn]) => {
        const d = fds.get(n(fd));
        if (!d || !d.write) return [ERRNO.badf];
        let total = 0;
        if (!d.node) {
          for (const [p, l] of iovecs(n(iovs), n(len))) {
            if (l) write(n(fd), mem().u8.slice(p, p + l));
            total += l;
          }
        } else if (d.node.kind === 'dir') return [ERRNO.isdir];
        else {
          if (d.append) d.pos = d.node.size;
          total = writeFile(d.node, d.pos, n(iovs), n(len));
          d.pos += total;
        }
        view().setUint32(n(pn), total, true);
        return [ERRNO.success];
      },
    },
    fd_read: {
      type: t([I, I, I, I], [I]),
      f: ([fd, iovs, len, pn]) => {
        const d = fds.get(n(fd));
        if (!d || !d.read) return [ERRNO.badf];
        let total = 0;
        if (!d.node) {
          for (const [p, l0] of iovecs(n(iovs), n(len))) {
            if (stdinAt >= stdin.length) break;
            const l = Math.min(l0, stdin.length - stdinAt);
            mem().u8.set(stdin.subarray(stdinAt, stdinAt + l), p);
            stdinAt += l;
            total += l;
          }
        } else if (d.node.kind === 'dir') return [ERRNO.isdir];
        else {
          total = readFile(d.node, d.pos, n(iovs), n(len));
          d.pos += total;
        }
        view().setUint32(n(pn), total, true);
        return [ERRNO.success];
      },
    },
    fd_pread: {
      type: t([I, I, I, L, I], [I]),
      f: ([fd, iovs, len, off, pn]) => {
        const d = fds.get(n(fd));
        if (!d || !d.read) return [ERRNO.badf];
        if (!d.node) return [ERRNO.spipe];
        if (d.node.kind === 'dir') return [ERRNO.isdir];
        view().setUint32(n(pn), readFile(d.node, Number(BigInt.asUintN(64, off as bigint)), n(iovs), n(len)), true);
        return [ERRNO.success];
      },
    },
    fd_pwrite: {
      type: t([I, I, I, L, I], [I]),
      f: ([fd, iovs, len, off, pn]) => {
        const d = fds.get(n(fd));
        if (!d || !d.write) return [ERRNO.badf];
        if (!d.node) return [ERRNO.spipe];
        if (d.node.kind === 'dir') return [ERRNO.isdir];
        view().setUint32(n(pn), writeFile(d.node, Number(BigInt.asUintN(64, off as bigint)), n(iovs), n(len)), true);
        return [ERRNO.success];
      },
    },
    fd_close: {
      type: t([I], [I]),
      f: ([fd]) => {
        const d = fds.get(n(fd));
        if (!d) return [ERRNO.badf];
        if (!d.node) return [ERRNO.success]; // the standard streams stay open
        fds.delete(n(fd));
        return [ERRNO.success];
      },
    },
    fd_seek: {
      type: t([I, L, I, I], [I]),
      f: ([fd, off, whence, pnew]) => {
        const d = fds.get(n(fd));
        if (!d) return [ERRNO.badf];
        if (!d.node) return [ERRNO.spipe];
        if (d.node.kind === 'dir') return [ERRNO.isdir];
        const base = n(whence) === 0 ? 0 : n(whence) === 1 ? d.pos : n(whence) === 2 ? d.node.size : -1;
        if (base < 0) return [ERRNO.inval];
        const at = BigInt(base) + BigInt.asIntN(64, off as bigint);
        if (at < 0n || at > 0x7fffffffn) return [ERRNO.inval];
        d.pos = Number(at);
        view().setBigUint64(n(pnew), at, true);
        return [ERRNO.success];
      },
    },
    fd_tell: {
      type: t([I, I], [I]),
      f: ([fd, p]) => {
        const d = fds.get(n(fd));
        if (!d) return [ERRNO.badf];
        if (!d.node) return [ERRNO.spipe];
        view().setBigUint64(n(p), BigInt(d.pos), true);
        return [ERRNO.success];
      },
    },
    fd_fdstat_get: {
      type: t([I, I], [I]),
      f: ([fd, p]) => {
        const d = fds.get(n(fd));
        if (!d) return [ERRNO.badf];
        // the filetype, the flags, the rights as wasmtime gives them (wasi-libc's F_GETFL and faccessat read them): every
        // right but reading without `read` and writing without `write`, inherited the same; a directory is read
        // only, the preopened one has both; stdin reads, stdout and stderr write
        mem().u8.fill(0, n(p), n(p) + 24);
        const v = view();
        v.setUint8(n(p), !d.node ? FT_CHAR : d.node.kind === 'dir' ? FT_DIR : FT_FILE);
        v.setUint16(n(p) + 2, (d.append ? FDFLAG_APPEND : 0) | (d.nonblock ? FDFLAG_NONBLOCK : 0), true);
        let r = !d.node ? (d.read ? RIGHT_FD_READ : RIGHT_FD_WRITE) | RIGHT_POLL : RIGHTS_ALL;
        if (d.node && !d.read) r &= ~(RIGHT_FD_READ | RIGHT_FD_READDIR);
        if (d.node && !d.write && d.preopen === undefined) r &= ~RIGHT_FD_WRITE;
        v.setBigUint64(n(p) + 8, r, true);
        v.setBigUint64(n(p) + 16, r, true);
        return [ERRNO.success];
      },
    },
    // as wasmtime: only a file's flags change, only append and nonblock (fcntl's F_SETFL, fdopen(fd, "a"), ioctl
    // FIONBIO); the sync flags are refused
    fd_fdstat_set_flags: {
      type: t([I, I], [I]),
      f: ([fd, flags]) => {
        const d = fds.get(n(fd));
        if (!d || !d.node || d.node.kind !== 'file') return [ERRNO.badf];
        if (n(flags) & (2 | 8 | 16)) return [ERRNO.inval];
        d.append = (n(flags) & FDFLAG_APPEND) !== 0;
        d.nonblock = (n(flags) & FDFLAG_NONBLOCK) !== 0;
        return [ERRNO.success];
      },
    },
    fd_filestat_get: {
      type: t([I, I], [I]),
      f: ([fd, p]) => {
        const d = fds.get(n(fd));
        if (!d) return [ERRNO.badf];
        filestat(d.node, n(p));
        return [ERRNO.success];
      },
    },
    fd_filestat_set_size: {
      type: t([I, L], [I]),
      f: ([fd, size]) => {
        const d = fds.get(n(fd));
        if (!d || !d.node) return [ERRNO.badf];
        if (d.node.kind === 'dir') return [ERRNO.isdir];
        if (!d.write) return [ERRNO.badf];
        const s = BigInt.asUintN(64, size as bigint);
        if (s > 0x7fffffffn) return [ERRNO.inval];
        grow(d.node, Number(s));
        if (Number(s) > d.node.size) d.node.data.fill(0, d.node.size, Number(s));
        d.node.size = Number(s);
        return [ERRNO.success];
      },
    },
    fd_sync: { type: t([I], [I]), f: ([fd]) => [fds.has(n(fd)) ? ERRNO.success : ERRNO.badf] },
    fd_datasync: { type: t([I], [I]), f: ([fd]) => [fds.has(n(fd)) ? ERRNO.success : ERRNO.badf] },
    fd_prestat_get: {
      type: t([I, I], [I]),
      f: ([fd, p]) => {
        const d = fds.get(n(fd));
        if (!d || d.preopen === undefined) return [ERRNO.badf];
        const v = view();
        v.setUint32(n(p), 0, true); // a directory
        v.setUint32(n(p) + 4, d.preopen.length, true);
        return [ERRNO.success];
      },
    },
    fd_prestat_dir_name: {
      type: t([I, I, I], [I]),
      f: ([fd, p, len]) => {
        const d = fds.get(n(fd));
        if (!d || d.preopen === undefined) return [ERRNO.badf];
        if (n(len) < d.preopen.length) return [ERRNO.inval];
        mem().u8.set(enc.encode(d.preopen), n(p));
        return [ERRNO.success];
      },
    },
    path_open: {
      type: t([I, I, I, I, I, L, L, I, I], [I]),
      f: ([dirfd, , path, len, oflags, rights, , fdflags, pfd]) => {
        const r = lookup(n(dirfd), str(n(path), n(len)));
        if (typeof r === 'number') return [r];
        const o = n(oflags);
        const rb = BigInt.asUintN(64, rights as bigint);
        const read = (rb & RIGHT_FD_READ) !== 0n,
          wr = (rb & RIGHT_FD_WRITE) !== 0n;
        let node = r.node;
        if (node) {
          if (o & O_CREAT && o & O_EXCL) return [ERRNO.exist];
          if (o & O_DIRECTORY && node.kind !== 'dir') return [ERRNO.notdir];
          if (node.kind === 'dir' && (wr || o & O_TRUNC)) return [ERRNO.isdir];
          if (node.kind === 'file' && o & O_TRUNC) node.size = 0;
        } else {
          if (!(o & O_CREAT) || o & O_DIRECTORY || !r.name) return [ERRNO.noent];
          node = { kind: 'file', data: new Uint8Array(0), size: 0, ino: fs!.ino() };
          r.dir.entries.set(r.name, node);
        }
        const fd = newFd({ node, pos: 0, read, write: wr && node.kind === 'file', append: (n(fdflags) & FDFLAG_APPEND) !== 0, nonblock: (n(fdflags) & FDFLAG_NONBLOCK) !== 0 });
        view().setUint32(n(pfd), fd, true);
        return [ERRNO.success];
      },
    },
    path_filestat_get: {
      type: t([I, I, I, I, I], [I]),
      f: ([dirfd, , path, len, p]) => {
        const r = lookup(n(dirfd), str(n(path), n(len)));
        if (typeof r === 'number') return [r];
        if (!r.node) return [ERRNO.noent];
        filestat(r.node, n(p));
        return [ERRNO.success];
      },
    },
    path_unlink_file: {
      type: t([I, I, I], [I]),
      f: ([dirfd, path, len]) => {
        const r = lookup(n(dirfd), str(n(path), n(len)));
        if (typeof r === 'number') return [r];
        if (!r.node) return [ERRNO.noent];
        if (r.node.kind === 'dir') return [ERRNO.isdir];
        r.dir.entries.delete(r.name); // descriptors open on it keep the node
        return [ERRNO.success];
      },
    },
    path_create_directory: {
      type: t([I, I, I], [I]),
      f: ([dirfd, path, len]) => {
        const r = lookup(n(dirfd), str(n(path), n(len)));
        if (typeof r === 'number') return [r];
        if (r.node) return [ERRNO.exist];
        r.dir.entries.set(r.name, { kind: 'dir', entries: new Map(), parent: r.dir, ino: fs!.ino() });
        return [ERRNO.success];
      },
    },
    path_remove_directory: {
      type: t([I, I, I], [I]),
      f: ([dirfd, path, len]) => {
        const r = lookup(n(dirfd), str(n(path), n(len)));
        if (typeof r === 'number') return [r];
        if (!r.node) return [ERRNO.noent];
        if (r.node.kind !== 'dir') return [ERRNO.notdir];
        if (!r.name) return [ERRNO.inval]; // '.', or a directory named through '..'
        if (r.node.entries.size) return [ERRNO.notempty];
        r.dir.entries.delete(r.name);
        return [ERRNO.success];
      },
    },
    path_rename: {
      type: t([I, I, I, I, I, I], [I]),
      f: ([fd1, p1, l1, fd2, p2, l2]) => {
        const a = lookup(n(fd1), str(n(p1), n(l1)));
        if (typeof a === 'number') return [a];
        const b = lookup(n(fd2), str(n(p2), n(l2)));
        if (typeof b === 'number') return [b];
        if (!a.node) return [ERRNO.noent];
        if (!a.name || !b.name) return [ERRNO.inval];
        if (a.node === b.node) return [ERRNO.success];
        if (b.node) {
          if (a.node.kind === 'file' && b.node.kind === 'dir') return [ERRNO.isdir];
          if (a.node.kind === 'dir' && b.node.kind === 'file') return [ERRNO.notdir];
          if (b.node.kind === 'dir' && b.node.entries.size) return [ERRNO.notempty];
        }
        if (a.node.kind === 'dir') for (let d = b.dir; ; d = d.parent) {
          if (d === a.node) return [ERRNO.inval]; // into itself
          if (d === d.parent) break;
        }
        a.dir.entries.delete(a.name);
        b.dir.entries.set(b.name, a.node);
        if (a.node.kind === 'dir') a.node.parent = b.dir;
        return [ERRNO.success];
      },
    },
    fd_readdir: {
      type: t([I, I, I, L, I], [I]),
      f: ([fd, buf, len, cookie, pused]) => {
        const d = fds.get(n(fd));
        if (!d) return [ERRNO.badf];
        if (!d.node || d.node.kind !== 'dir') return [ERRNO.notdir];
        const list: [string, MemNode][] = [['.', d.node], ['..', d.node.parent], ...[...d.node.entries].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))];
        // each entry: d_next (u64), d_ino (u64), d_namlen (u32), d_type (u8), 3 bytes of padding, the name; the last
        // one may be cut off at the end of the buffer (the caller then asks again from its cookie)
        const out: number[] = [];
        for (let i = Number(BigInt.asUintN(64, cookie as bigint)); i < list.length && out.length < n(len); i++) {
          const [name, node] = list[i];
          const e = new Uint8Array(24 + name.length);
          const v = new DataView(e.buffer);
          v.setBigUint64(0, BigInt(i + 1), true);
          v.setBigUint64(8, BigInt(node.ino), true);
          v.setUint32(16, name.length, true);
          v.setUint8(20, node.kind === 'dir' ? FT_DIR : FT_FILE);
          for (let k = 0; k < name.length; k++) e[24 + k] = name.charCodeAt(k);
          for (const b of e) out.push(b);
        }
        const used = Math.min(out.length, n(len));
        mem().u8.set(out.slice(0, used), n(buf));
        view().setUint32(n(pused), used, true);
        return [ERRNO.success];
      },
    },
    proc_exit: {
      type: t([I], []),
      f: ([code]) => {
        throw new WasiExit(n(code));
      },
    },
    clock_time_get: {
      type: t([I, L, I], [I]),
      f: ([id, , p]) => {
        view().setBigUint64(n(p), clockNs(n(id)), true);
        return [ERRNO.success];
      },
    },
    random_get: {
      type: t([I, I], [I]),
      f: ([p, len]) => {
        // deterministic: tests must not depend on it
        let x = 0x9e3779b9;
        for (let i = 0; i < n(len); i++) {
          x ^= x << 13;
          x ^= x >>> 17;
          x ^= x << 5;
          mem().u8[n(p) + i] = x & 0xff;
        }
        return [ERRNO.success];
      },
    },
    sched_yield: { type: t([], [I]), f: () => [ERRNO.success] },
    // the rest of preview 1 (CTK-018: wasi-libc's nanosleep, sleep, poll and select use poll_oneoff, clock_getres
    // clock_res_get, dup2 fd_renumber, …); the in-memory file system has no times and no symbolic links
    clock_res_get: {
      type: t([I, I], [I]),
      f: ([id, p]) => {
        if (n(id) > 3) return [ERRNO.inval];
        view().setBigUint64(n(p), 1000n, true); // performance.now(): a microsecond or finer
        return [ERRNO.success];
      },
    },
    poll_oneoff: {
      type: t([I, I, I, I], [I]),
      f: ([pin, pout, nsubs, pnevents]) => {
        // subscriptions (48 bytes: userdata, tag, then a clock's id, timeout, precision, flags, or an fd) and events
        // (32 bytes: userdata, error, type, nbytes, flags): a descriptor is always ready; with none, the call waits
        // for the earliest clock (in real time, unless opts.now gives the time) and reports it
        const count = n(nsubs);
        if (!count) return [ERRNO.inval];
        const v = view();
        let ne = 0;
        const event = (sub: number, err: number, type: number) => {
          const e = n(pout) + 32 * ne++;
          mem().u8.fill(0, e, e + 32);
          v.setBigUint64(e, v.getBigUint64(sub, true), true);
          v.setUint16(e + 8, err, true);
          v.setUint8(e + 10, type);
        };
        for (let i = 0; i < count; i++) {
          const s = n(pin) + 48 * i;
          const tag = v.getUint8(s + 8);
          if (tag === 1 || tag === 2) event(s, fds.has(v.getUint32(s + 16, true)) ? ERRNO.success : ERRNO.badf, tag);
        }
        if (!ne) {
          let best = -1,
            wait = 0n;
          for (let i = 0; i < count; i++) {
            const s = n(pin) + 48 * i;
            if (v.getUint8(s + 8) !== 0) continue;
            const id = v.getUint32(s + 16, true);
            if (id > 3) return [ERRNO.inval];
            const timeout = v.getBigUint64(s + 24, true);
            const now = clockNs(id);
            const w = v.getUint16(s + 40, true) & 1 ? (timeout > now ? timeout - now : 0n) : timeout;
            if (best < 0 || w < wait) (best = i), (wait = w);
          }
          if (best < 0) return [ERRNO.inval];
          if (!opts.now && wait > 0n) {
            const ms = Number(wait / 1000000n) + 1;
            try {
              Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
            } catch {
              for (const end = Date.now() + ms; Date.now() < end; );
            }
          }
          event(n(pin) + 48 * best, ERRNO.success, 0);
        }
        v.setUint32(n(pnevents), ne, true);
        return [ERRNO.success];
      },
    },
    fd_renumber: {
      type: t([I, I], [I]),
      f: ([from, to]) => {
        // as wasmtime: any two open descriptors, the standard streams too (musl's freopen of stdout: dup3 onto 1)
        const a = fds.get(n(from));
        if (!a || !fds.has(n(to))) return [ERRNO.badf];
        if (n(from) !== n(to)) {
          fds.set(n(to), a);
          fds.delete(n(from));
        }
        return [ERRNO.success];
      },
    },
    // fd_advise and fd_allocate take a file's descriptor (not a standard stream, not a directory); as wasmtime,
    // fd_allocate is not supported (posix_fallocate says ENOTSUP)
    fd_advise: { type: t([I, L, L, I], [I]), f: ([fd, , , advice]) => [fds.get(n(fd))?.node?.kind !== 'file' ? ERRNO.badf : n(advice) > 5 ? ERRNO.inval : ERRNO.success] },
    fd_fdstat_set_rights: { type: t([I, L, L], [I]), f: ([fd]) => [fds.has(n(fd)) ? ERRNO.success : ERRNO.badf] },
    fd_allocate: { type: t([I, L, L], [I]), f: ([fd]) => [fds.get(n(fd))?.node?.kind !== 'file' ? ERRNO.badf : ERRNO.notsup] },
    fd_filestat_set_times: { type: t([I, L, L, I], [I]), f: ([fd]) => [fds.has(n(fd)) ? ERRNO.success : ERRNO.badf] },
    path_filestat_set_times: {
      type: t([I, I, I, I, L, L, I], [I]),
      f: ([dirfd, , path, len]) => {
        const r = lookup(n(dirfd), str(n(path), n(len)));
        if (typeof r === 'number') return [r];
        return [r.node ? ERRNO.success : ERRNO.noent];
      },
    },
    path_link: {
      type: t([I, I, I, I, I, I, I], [I]),
      f: ([fd1, flags, p1, l1, fd2, p2, l2]) => {
        if (n(flags) & 1) return [ERRNO.inval]; // as wasmtime: lookupflags.symlink_follow is refused
        const a = lookup(n(fd1), str(n(p1), n(l1)));
        if (typeof a === 'number') return [a];
        const b = lookup(n(fd2), str(n(p2), n(l2)));
        if (typeof b === 'number') return [b];
        if (!a.node) return [ERRNO.noent];
        if (a.node.kind === 'dir') return [ERRNO.perm];
        if (b.node) return [ERRNO.exist];
        b.dir.entries.set(b.name, a.node);
        return [ERRNO.success];
      },
    },
    path_readlink: {
      type: t([I, I, I, I, I, I], [I]),
      f: ([dirfd, path, len]) => {
        const r = lookup(n(dirfd), str(n(path), n(len)));
        if (typeof r === 'number') return [r];
        return [r.node ? ERRNO.inval : ERRNO.noent]; // nothing is a symbolic link
      },
    },
    path_symlink: { type: t([I, I, I, I, I], [I]), f: () => [ERRNO.notsup] },
    sock_accept: { type: t([I, I, I], [I]), f: ([fd]) => [fds.has(n(fd)) ? ERRNO.notsock : ERRNO.badf] },
    sock_recv: { type: t([I, I, I, I, I, I], [I]), f: ([fd]) => [fds.has(n(fd)) ? ERRNO.notsock : ERRNO.badf] },
    sock_send: { type: t([I, I, I, I, I], [I]), f: ([fd]) => [fds.has(n(fd)) ? ERRNO.notsock : ERRNO.badf] },
    sock_shutdown: { type: t([I, I], [I]), f: ([fd]) => [fds.has(n(fd)) ? ERRNO.notsock : ERRNO.badf] },
  };
  return { funcs, bind: i => void (bytes = () => i.mem0().u8), bindBytes: b => void (bytes = b), memory: () => bytes!() };
}

/** the exit code of a program that trapped (as for SIGABRT), on every engine */
export const TRAP_EXIT = 134;

export interface WasiResult {
  /** the exit code: proc_exit's, 0 when _start returns, TRAP_EXIT on a trap */
  code: number;
  /** the trap's message, when the program trapped (also written to stderr as `wasm trap: MESSAGE`) */
  trap?: string;
  /** what the program wrote to fd 1 and fd 2, as bytes when collected */
  stdout: Uint8Array;
  stderr: Uint8Array;
  /** with WasiOptions.profile: the counters at the end of the run */
  profile?: Profile;
}

/**
 * the host's functions as JavaScript functions for WebAssembly's JS API (`WebAssembly.instantiate(bytes, {
 * wasi_snapshot_preview1: jsImports(host) })`): i32 arrive as numbers and i64 as BigInts, as the host takes them; a
 * function with a result returns it. Bind the host to the instance's memory with `bindBytes` before the first call.
 */
export function jsImports(host: WasiHost): Record<string, (...args: unknown[]) => unknown> {
  const out: Record<string, (...args: unknown[]) => unknown> = {};
  for (const [name, h] of Object.entries(host.funcs))
    out[name] = (...args: unknown[]) => {
      const r = h.f(args);
      return r.length ? r[0] : undefined;
    };
  return out;
}

/** A write callback streams the bytes directly. Otherwise the host passes owned
 * byte slices, one per non-empty iovec, to be joined once at command exit. */
export function commandOutput(stream?: WasiOptions['write']) {
  const out: Uint8Array[] = [], err: Uint8Array[] = [];
  const write = stream ?? ((fd: number, bytes: Uint8Array) => { (fd === 1 ? out : err).push(bytes); });
  function join(chunks: Uint8Array[]): Uint8Array {
    const all = new Uint8Array(chunks.reduce((n, chunk) => n + chunk.length, 0));
    let offset = 0;
    for (const chunk of chunks) {
      all.set(chunk, offset);
      offset += chunk.length;
    }
    return all;
  }
  return { write, bytes: () => ({ stdout: join(out), stderr: join(err) }) };
}

/** Decode only at the consumer. Latin-1 preserves one code point per byte,
 * including 0x80..0x9f which a web TextDecoder would map through Windows-1252. */
export function outputText<T extends { stdout: Uint8Array; stderr: Uint8Array }>(result: T, encoding: 'latin1' | 'utf8'):
    Omit<T, 'stdout' | 'stderr'> & { stdout: string; stderr: string } {
  const { stdout, stderr, ...rest } = result;
  function decode(bytes: Uint8Array): string {
    if (encoding === 'utf8') return new TextDecoder().decode(bytes);
    let text = '';
    for (const byte of bytes) text += String.fromCharCode(byte);
    return text;
  }
  return { ...rest, stdout: decode(stdout), stderr: decode(stderr) };
}
