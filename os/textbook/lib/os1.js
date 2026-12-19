// lib/os1.js — OS-1 "Loader": a kernel that loads several programs one after another, each as its own instance with
// its own linear memory and its own table of open objects, behind one of two system-call interfaces ("personalities")
// over one in-memory file tree. Chapter 3 builds it.
//
//   const { OS1 } = require('book:lib/os1');
//   const os = new OS1();                                      // the file tree TREE, at most 16 pages per process
//   os.load(bytes, 'posix')        → { ok, phase, error, mod } // decode, validate, link, allocate (start runs in spawn)
//   os.spawn(bytes, { personality: 'posix' | 'handles', home: '/home/ada', engine: 'machine' | 'native', input, fuel })
//     → { pid, status, phase, error, output, counters: { steps, crossings, copied }, calls, table }
//   os.run([{ name, bytes, personality, home }, …]) → one result per program, run one after another
//
// Every pointer a program passes is checked in exactly two functions, copyIn and copyOut, and every byte they move
// is counted: `copied` is the book's third cost unit (Chapter 3), next to steps and crossings (Chapter 1).
const { decode, validate, Machine } = require('book:lib/machine');

const ERR = { ENOENT: -2, EBADF: -9, EACCES: -13, EFAULT: -14, EINVAL: -22 };
const ERRNAME = Object.fromEntries(Object.entries(ERR).map(([k, v]) => [v, k]));

// The file tree both personalities share. Directories are implied by the paths.
const TREE = {
  '/etc/motd': 'Welcome to OS-1. Every program here is its own instance.\n',
  '/home/ada/notes.txt': 'Note G: a program for the engine that computes\nthe Bernoulli numbers, one card at a time.\nCheck the table of operations twice:\nthe engine does exactly what the cards say.\n',
  '/home/ada/todo.txt': '1. send Note G to Babbage\n2. fix the variable cards in step 4\n',
  '/home/bob/diary.txt': 'Dear diary: the spare key is under the mat.\n',
};

/* ---------- names: how each personality turns a path into a file ---------- */
// Split a path into components, dropping empty ones and '.'.
const parts = (p) => p.split('/').filter((c) => c && c !== '.');
const isDir = (d, files) => d === '/' || Object.keys(files).some((f) => f.startsWith(d + '/'));
// Walk components from directory `start` (a list of names): '..' climbs and stops at the root, every other component
// must be a directory except the last, which must be a file. Returns the file's absolute path or an error number.
function walk(start, comps, files) {
  const out = start.slice();
  for (let i = 0; i < comps.length; i++) {
    const c = comps[i];
    if (c === '..') { out.pop(); continue; }
    out.push(c);
    const here = '/' + out.join('/');
    if (i < comps.length - 1 && !isDir(here, files)) return ERR.ENOENT;
  }
  const full = '/' + out.join('/');
  return full in files ? full : isDir(full, files) ? ERR.EINVAL : ERR.ENOENT;   // a directory is not a file
}
// POSIX: an absolute path, or one relative to the working directory, names any file in the tree.
function posixLookup(cwd, path, files) {
  if (path === '') return ERR.ENOENT;
  return walk(path.startsWith('/') ? [] : parts(cwd), parts(path), files);
}
// Handles: a relative path beneath a directory the caller holds. An absolute path or any '..' is refused before any
// lookup, so the answer does not depend on what exists outside the directory.
function handleLookup(dir, path, files) {
  if (path === '' || path.startsWith('/') || path.split('/').includes('..')) return ERR.EINVAL;
  return walk(parts(dir), parts(path), files);
}

/* ---------- the boundary: the only two places the kernel touches a guest's memory ---------- */
// A guest pointer is an i32. Read it as unsigned, and refuse unless every byte of [ptr, ptr + len) is in memory.
function range(p, ptr, len) {
  const a = ptr >>> 0, n = len >>> 0, mem = p.memory();
  return a + n <= mem.length ? [a, n, mem] : null;
}
// copy-in: guest → kernel. The kernel works on its own copy, which the guest cannot change after the check.
function copyIn(p, ptr, len) {
  const r = range(p, ptr, len); if (!r) return null;
  const [a, n, mem] = r, bytes = mem.slice(a, a + n);
  p.counters.copied += n; p.cur.in = { at: a, bytes: Array.from(bytes) };
  return bytes;
}
// copy-out: kernel → guest, into a range already checked with range().
function copyOut(p, a, bytes) {
  p.memory().set(bytes, a);
  p.counters.copied += bytes.length; p.cur.out = { at: a, bytes: Array.from(bytes) };
}
const str = (bytes) => String.fromCharCode(...bytes);
const enc = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);

/* ---------- the objects a process can hold, and its table of them ---------- */
const describe = (o) => (!o ? null : o.kind === 'dir' ? `dir ${o.path}${o.preopen ? ' (preopen)' : ''}` : o.kind === 'file' ? `file ${o.path} @${o.pos}` : o.name === 'console' ? 'console' : `${o.name} (console)`);
function install(p, obj) { let i = p.table.indexOf(null); if (i < 0) i = p.table.length; p.table[i] = obj; return i; }   // the lowest free slot, as open(2) does

function readObj(p, o, ptr, len) {
  const r = range(p, ptr, len); if (!r) return ERR.EFAULT;
  let bytes;
  if (o.kind === 'file') { const data = p.os.files[o.path]; bytes = enc(data.slice(o.pos, o.pos + r[1])); o.pos += bytes.length; }
  else { bytes = enc(p.input.slice(p.inPos, p.inPos + r[1])); p.inPos += bytes.length; }
  copyOut(p, r[0], bytes);
  return bytes.length;
}
function writeObj(p, ptr, len) {
  const bytes = copyIn(p, ptr, len); if (!bytes) return ERR.EFAULT;
  for (const b of bytes) p.out.push(b);
  return bytes.length;
}
const get = (p, fd) => (fd >= 0 && fd < p.table.length ? p.table[fd] : null);

/* ---------- the two personalities: a system-call table each ---------- */
// type: the i32 parameters and results the import must declare; the loader checks it at link time.
const T = (n) => ({ params: Array(n).fill('i32'), results: ['i32'] });
const PERSONALITIES = {
  // POSIX-like: any path names any file (ambient authority); descriptors 0, 1, 2 are the console.
  posix: {
    module: 'posix',
    table: () => [{ kind: 'console', name: 'stdin', read: true }, { kind: 'console', name: 'stdout', write: true }, { kind: 'console', name: 'stderr', write: true }],
    calls: {
      open: { type: T(2), fn(p, ptr, len) {
        const bytes = copyIn(p, ptr, len); if (!bytes) return ERR.EFAULT;
        const r = posixLookup(p.cwd, str(bytes), p.os.files);
        return typeof r === 'number' ? r : install(p, { kind: 'file', path: r, pos: 0 });
      } },
      read: { type: T(3), fn(p, fd, ptr, len) { const o = get(p, fd); if (!o || !(o.kind === 'file' || o.read)) return ERR.EBADF; return readObj(p, o, ptr, len); } },
      write: { type: T(3), fn(p, fd, ptr, len) { const o = get(p, fd); if (!o || !o.write) return ERR.EBADF; return writeObj(p, ptr, len); } },
      close: { type: T(1), fn(p, fd) { if (!get(p, fd)) return ERR.EBADF; p.table[fd] = null; return 0; } },
    },
  },
  // Handle-based: handle 0 is a directory the kernel opened before the program started (a preopen), handle 1 the
  // console. A file can be named only relative to a directory handle the process holds.
  handles: {
    module: 'fs',
    table: (home) => [{ kind: 'dir', path: home, preopen: true }, { kind: 'console', name: 'console', read: true, write: true }],
    calls: {
      open_at: { type: T(3), fn(p, h, ptr, len) {
        const d = get(p, h); if (!d || d.kind !== 'dir') return ERR.EBADF;
        const bytes = copyIn(p, ptr, len); if (!bytes) return ERR.EFAULT;
        const r = handleLookup(d.path, str(bytes), p.os.files);
        return typeof r === 'number' ? r : install(p, { kind: 'file', path: r, pos: 0 });
      } },
      read: { type: T(3), fn(p, h, ptr, len) { const o = get(p, h); if (!o) return ERR.EBADF; if (o.kind === 'dir') return ERR.EINVAL; if (!(o.kind === 'file' || o.read)) return ERR.EBADF; return readObj(p, o, ptr, len); } },
      write: { type: T(3), fn(p, h, ptr, len) { const o = get(p, h); if (!o || !o.write) return ERR.EBADF; return writeObj(p, ptr, len); } },
      close: { type: T(1), fn(p, h) { if (!get(p, h)) return ERR.EBADF; p.table[h] = null; return 0; } },
    },
  },
};
const sig = (t) => `(${t.params.join(' ')}) → ${t.results.length ? t.results.join(' ') : '()'}`;

/* ---------- the loader ---------- */
// Phases 1–4 refuse a program before any of its code runs; phase 5, the start function, runs in spawn.
function load(bytes, personality, { maxPages = 16 } = {}) {
  const P = PERSONALITIES[personality], refuse = (phase, error) => ({ ok: false, phase, error });
  let mod;
  try { mod = decode(bytes); } catch (e) { return refuse('decode', e.message); }                          // 1. decode
  const v = validate(mod); if (!v.ok) return refuse('validate', v.error);                                  // 2. validate
  for (const im of mod.imports) {                                                                          // 3. link
    const call = im.module === P.module && Object.hasOwn(P.calls, im.name) ? P.calls[im.name] : null;
    if (!call) return refuse('link', `unknown import ${im.module}.${im.name}`);
    const want = mod.types[im.type];
    if (sig(want) !== sig(call.type)) return refuse('link', `${im.module}.${im.name} is ${sig(call.type)}, but the program imports it as ${sig(want)}`);
  }
  const ex = (name, kind) => mod.exports.find((e) => e.name === name && e.kind === kind);
  const st = ex('_start', 'func');
  if (!st || sig(mod.typeOfFunc(st.index)) !== '() → ()') return refuse('link', 'the program exports no function _start of type () → ()');
  if (!ex('memory', 'memory')) return refuse('link', 'the program exports no memory named "memory"');
  const pages = mod.memory.min;                                                                             // 4. allocate
  if (pages > maxPages) return refuse('allocate', `the program asks for ${pages} pages of memory; OS-1 gives a process at most ${maxPages}`);
  for (const d of mod.datas) if (d.offset + d.bytes.length > pages * 65536) return refuse('allocate', `a data segment at ${d.offset} does not fit in ${pages * 65536} bytes`);
  return { ok: true, mod };
}

/* ---------- the kernel ---------- */
class OS1 {
  constructor({ files = TREE, maxPages = 16 } = {}) { this.files = { ...files }; this.maxPages = maxPages; this.pid = 0; }
  load(bytes, personality) { return load(bytes, personality, { maxPages: this.maxPages }); }
  spawn(bytes, { personality = 'posix', home = '/home/ada', input = '', engine = 'machine', fuel = 1000000, name = '' } = {}) {
    const P = PERSONALITIES[personality], pid = ++this.pid;
    const p = { os: this, pid, name, personality, cwd: home, input, inPos: 0, out: [], table: P.table(home), counters: { steps: 0, crossings: 0, copied: 0 }, calls: [], memory: () => new Uint8Array(0), cur: null };
    const result = (status, extra = {}) => ({ pid, name, personality, status, output: str(p.out), counters: { ...p.counters }, calls: p.calls, table: p.table.map(describe), ...extra });
    const L = this.load(bytes, personality);
    if (!L.ok) return result('refused', { phase: L.phase, error: L.error });
    // the system-call table this process is linked against: each entry records the call, then runs it
    const sys = (name, call) => (...args) => {
      const m = engine === 'machine' ? args.pop() : null;
      args = args.map((a) => a | 0);
      p.cur = { name, args, in: null, out: null, steps: m ? m.counters.steps : null };
      const r = call.fn(p, ...args);
      p.calls.push({ ...p.cur, result: r, crossings: (m ? m.counters.crossings : p.counters.crossings), copied: p.counters.copied, table: p.table.map(describe), outLen: p.out.length });
      return r;
    };
    const imports = { [P.module]: {} };
    for (const [k, c] of Object.entries(P.calls)) imports[P.module][k] = sys(k, c);
    if (engine === 'native') return this.runNative(bytes, imports, p, result, P);
    let m;
    m = new Machine(L.mod, imports, { fuel });                                                               // allocate, copy data, 5. start
    if (m.status === 'trapped') return result('refused', { phase: 'start', error: m.trapped.message });
    p.memory = () => m.memory;
    m.call('_start');
    while (m.running) m.step();
    p.counters.steps = m.counters.steps; p.counters.crossings = m.counters.crossings;
    return result(m.status, { error: m.trapped ? m.trapped.message : null });
  }
  // The same kernel on the host's own engine: it counts crossings by wrapping each import, and cannot count steps.
  runNative(bytes, imports, p, result, P) {
    p.counters.steps = null;
    const wrap = { [P.module]: {} };
    for (const [k, f] of Object.entries(imports[P.module])) wrap[P.module][k] = (...a) => { p.counters.crossings++; return f(...a); };
    let inst;
    try { inst = new WebAssembly.Instance(new WebAssembly.Module(bytes), wrap); }
    catch (e) { if (e instanceof WebAssembly.RuntimeError) return result('refused', { phase: 'start', error: e.message }); throw e; }
    p.memory = () => new Uint8Array(inst.exports.memory.buffer);
    p.counters.crossings++;
    try { inst.exports._start(); } catch (e) { if (e instanceof WebAssembly.RuntimeError) return result('trapped', { error: e.message }); throw e; }
    return result('done', { error: null });
  }
  // several programs, one after another; each gets a fresh instance, memory and table
  run(list) { return list.map((x) => this.spawn(x.bytes, { ...x })); }
}

// Every file a personality lets a process name: try every path of up to `depth` components drawn from the names in
// the tree, '.' and '..', with and without a leading '/'. Returns the set of files that some path opens.
function reachable(personality, { home = '/home/ada', files = TREE, depth = 4 } = {}) {
  const names = [...new Set(Object.keys(files).flatMap(parts)), '.', '..'];
  const found = new Map(); let tried = 0;
  const visit = (prefix, k) => {
    if (k > 0) for (const lead of ['', '/']) {
      const path = lead + prefix.join('/'); tried++;
      const r = personality === 'posix' ? posixLookup(home, path, files) : handleLookup(home, path, files);
      if (typeof r === 'string' && (!found.has(r) || path.length < found.get(r).length)) found.set(r, path);   // keep the shortest name
    }
    if (k < depth) for (const n of names) visit([...prefix, n], k + 1);
  };
  visit([], 0);
  return { files: found, tried };
}

module.exports = { OS1, TREE, ERR, ERRNAME, PERSONALITIES, load, posixLookup, handleLookup, reachable, sig, describe };
