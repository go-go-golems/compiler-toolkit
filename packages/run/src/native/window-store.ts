// Only compiler-owned Mid may reach the native window. A digest can detect
// stale or corrupt records, but only a trusted owner can supply executable code.
import { createHash } from 'node:crypto';
import { closeSync, constants as f, fstatSync, lstatSync, openSync, readFileSync, readdirSync, readSync, renameSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { Documented, tk } from '@go-go-golems/compiler-toolkit';
import { writeMid, type MidProgram } from '@go-go-golems/ctk-mid';
import type { WindowLink } from '../window.ts';
import { hostTarget, NATIVE_SRC } from './build.ts';
import { withWindowImage } from './window-image.ts';

const digestBytes = 32; // SHA-256
const fileName = /^[0-9a-f]{64}\.window$/;
let abi: string | undefined;

function identity(build: string, unit: MidProgram, widths: readonly number[]) {
  abi ??= createHash('sha256').update(readFileSync(join(NATIVE_SRC, 'runtime.h')))
    .update(readFileSync(join(NATIVE_SRC, 'window.c'))).digest('hex');
  const contract = ['ctk-window/1', build, abi, process.platform, hostTarget(),
    { verify: true, vectorize: false }, unit.features, widths];
  return createHash('sha256').update(JSON.stringify(contract))
    .update(writeMid(unit.module, unit.ir)).digest('hex');
}

function digest(key: string, payload: Buffer) {
  return createHash('sha256').update(key).update(payload).digest();
}

// Hold the checked directory for the duration of this synchronous operation.
// The deployment controls its ancestors, mounts and all writers.
function directory<T>(path: string, use: (root: string) => T) {
  // A trailing slash would make a final symlink an intermediate component.
  const leaf = path.replace(/\/+$/, '') || '/';
  const fd = openSync(leaf, f.O_RDONLY | f.O_DIRECTORY | f.O_NOFOLLOW);
  try {
    const s = fstatSync(fd);
    if (s.uid !== process.geteuid!() || (s.mode & 0o077))
      throw Error('window store requires a private, owner-only directory');
    return use('/proc/self/fd/' + fd);
  } finally { closeSync(fd); }
}

function copy(root: string, key: string, limit: number, path: string) {
  let fd: number;
  try {
    fd = openSync(join(root, key + '.window'), f.O_RDONLY | f.O_NOFOLLOW | f.O_NONBLOCK);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return 'absent';
    if (code === 'ELOOP' || code === 'EACCES') return 'invalid';
    throw e;
  }
  try {
    const s = fstatSync(fd);
    if (!s.isFile() || s.nlink !== 1 || s.uid !== process.geteuid!() ||
        (s.mode & 0o077) || s.size <= digestBytes || s.size > limit) return 'invalid';
    const bytes = Buffer.alloc(s.size);
    for (let pos = 0; pos < bytes.length;) {
      const n = readSync(fd, bytes, pos, bytes.length - pos, null);
      if (!n) return 'invalid';
      pos += n;
    }
    const payload = bytes.subarray(digestBytes);
    if (!digest(key, payload).equals(bytes.subarray(0, digestBytes))) return 'invalid';
    // Never dlopen the cache path. The checked copy has its own loader name
    // and cannot change when another publisher replaces or evicts the record.
    writeFileSync(path, payload, { flag: 'wx', mode: 0o600 });
    return 'hit';
  } finally { closeSync(fd); }
}

// One exclusive staging file serializes capacity checks, renames and eviction.
// Readers never wait for a writer. An interrupted publication can leave this
// file behind, in which case links proceed without admitting new products.
function exclusive(root: string, action: (fd: number, records: string[]) => string | undefined) {
  const pending = join(root, '.window.pending');
  let fd: number;
  try { fd = openSync(pending, 'wx', 0o600); }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') return;
    throw e;
  }
  let renamed = false;
  try {
    let destination: string | undefined;
    try {
      const records = readdirSync(root).filter(name => fileName.test(name)).map(name => join(root, name));
      destination = action(fd, records);
    } finally { closeSync(fd); }
    if (destination) {
      renameSync(pending, destination);
      renamed = true;
    }
    return renamed;
  } finally { if (!renamed) unlinkSync(pending); }
}

function publish(root: string, key: string, limit: number, path: string) {
  const destination = join(root, key + '.window');
  return exclusive(root, (fd, records) => {
    let available = limit;
    for (const file of records) {
      const s = lstatSync(file);
      if (file !== destination) available -= s.size;
      else if (!s.isFile() || s.nlink !== 1) return;
    }
    if (lstatSync(path).size + digestBytes > available) return;
    const payload = readFileSync(path);
    const bytes = Buffer.concat([digest(key, payload), payload]);
    for (let pos = 0; pos < bytes.length;) {
      const n = writeSync(fd, bytes, pos, bytes.length - pos, pos);
      if (!n) throw Error('incomplete native window product write');
      pos += n;
    }
    return destination;
  });
}

type Settings = {
  directory: string; build: string; capacity: number;
  hits: number; absent: number; invalid: number; published: number; skipped: number;
};

class WindowStore extends Documented<Settings> {
  private readonly state: Settings;
  constructor(path: string, build: string, capacity: number) {
    super();
    if (!isAbsolute(path) || !build || !Number.isSafeInteger(capacity) || capacity <= 0)
      throw Error('window store needs an absolute directory, deployment build ID and byte budget');
    this.state = { directory: path, build, capacity, hits: 0, absent: 0, invalid: 0, published: 0, skipped: 0 };
    this.doc({ summary: 'Reuse checked native windows in a trusted, owner-only deployment directory.' });
  }
  describe() { return { ...this.state }; }
  protected settings() { return this.describe(); }

  /** Each call checks the input and opens a fresh, independently owned image. */
  readonly link: WindowLink = (program, words) => {
    const state = this.state;
    return directory(state.directory, root =>
      withWindowImage(program, words, open => open(), (unit, widths, path) => {
        const key = tk.stage('window.key', () => identity(state.build, unit, widths));
        const result = tk.stage('window.lookup', () => copy(root, key, state.capacity, path));
        if (result === 'hit') {
          state.hits++;
          return { hit: true };
        }
        state[result]++;
        return { hit: false, publish() {
          const saved = tk.stage('window.publish', () => publish(root, key, state.capacity, path));
          if (saved) state.published++;
          else state.skipped++;
        } };
      }));
  };

  /** Remove completed window products in this dedicated directory across
   * builds. Return logical bytes removed, or undefined while a writer is busy. */
  evict() {
    let bytes: number | undefined;
    directory(this.state.directory, root => exclusive(root, (_, records) => {
      bytes = 0;
      for (const file of records) {
        const s = lstatSync(file);
        if (!s.isFile() || s.nlink !== 1) continue;
        unlinkSync(file);
        bytes += s.size;
      }
      return undefined;
    }));
    return bytes;
  }
}

export type { WindowStore };

/** Supply a private directory, a revision covering compiler, toolchain and
 * application ABI, and a total published-byte budget. Linux with procfs only. */
export function windowStore(directory: string, build: string, capacity: number): WindowStore {
  return new WindowStore(directory, build, capacity);
}
