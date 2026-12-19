// lib/fs9.js — Chapter 9's file layer for OS-4: a file-system interface with an in-memory implementation (MemFS),
// per-process name spaces in the style of Plan 9 (bind, mount, union directories), a small model of a disk update
// with and without a journal, and the guest interface for files: open, read, write, close, and two ways to wait for
// slow input, readiness (poll) and completion (a submission ring and a completion ring in the guest's memory).
//
//   const { MemFS, Namespace, Files, journal } = require('book:lib/fs9');
//   const fs = MemFS.from({ home: { ada: { 'notes.txt': 'hi\n' } } });
//   const ns = new Namespace(fs); ns.bind('/home/ada', '/usr', 'replace'); ns.walk('/usr/notes.txt')
//   const k = new Postbox(); Files.attach(k); k.spawn('cat', src, { ns, streams });
const { ERR } = require('book:lib/os4');
const { Machine } = require('book:lib/machine');
const E = { ENOENT: -2, EBADF: -9, EAGAIN: -11, EACCES: -13, EFAULT: -14, ENOTDIR: -20, EISDIR: -21, EINVAL: -22 };
const te = new TextEncoder(), td = new TextDecoder();

/* ---------- a file system: inodes, directory entries, and the interface the rest of the kernel uses ---------- */
// The interface (the kernel's VFS calls these and nothing else): root, lookup, create, read, write, readdir, stat.
// MemFS keeps everything in maps: an inode is { ino, kind, data, nlink }, a directory's data maps names to inodes.
let fsIds = 0;
class MemFS {
  constructor(name = 'memfs') { this.id = fsIds++; this.name = name; this.inodes = new Map(); this.next = 2; this.lookups = 0; this.root = this.alloc('dir'); }
  alloc(kind) { const ino = this.next++; this.inodes.set(ino, { ino, kind, data: kind === 'dir' ? new Map() : new Uint8Array(0), nlink: 0 }); return ino; }
  lookup(dir, name) {
    this.lookups++;
    const d = this.inodes.get(dir); if (!d) return E.ENOENT; if (d.kind !== 'dir') return E.ENOTDIR;
    return d.data.has(name) ? d.data.get(name) : E.ENOENT;
  }
  create(dir, name, kind = 'file') {
    const d = this.inodes.get(dir); if (!d || d.kind !== 'dir') return E.ENOTDIR;
    if (d.data.has(name)) return d.data.get(name);
    const ino = this.alloc(kind); d.data.set(name, ino); this.inodes.get(ino).nlink++; return ino;
  }
  read(ino, off, n) { const f = this.inodes.get(ino); if (f.kind === 'dir') return E.EISDIR; return f.data.subarray(off, off + n); }
  write(ino, off, bytes) {
    const f = this.inodes.get(ino); if (f.kind === 'dir') return E.EISDIR;
    if (off + bytes.length > f.data.length) { const g = new Uint8Array(off + bytes.length); g.set(f.data); f.data = g; }
    f.data.set(bytes, off); return bytes.length;
  }
  readdir(ino) { const d = this.inodes.get(ino); return d && d.kind === 'dir' ? [...d.data.keys()] : E.ENOTDIR; }
  stat(ino) { const f = this.inodes.get(ino); return f ? { kind: f.kind, size: f.kind === 'dir' ? f.data.size : f.data.length, nlink: f.nlink } : E.ENOENT; }
  // build a tree from nested objects: strings are files, objects are directories
  static from(tree, name) { const fs = new MemFS(name); const add = (dir, t) => { for (const [k, v] of Object.entries(t)) { if (typeof v === 'string') fs.write(fs.create(dir, k), 0, te.encode(v)); else add(fs.create(dir, k, 'dir'), v); } }; add(fs.root, tree); return fs; }
}

// A device file system: files whose reads and writes are functions, such as the console at /dev/cons.
class DevFS extends MemFS {
  constructor(name, files) { super(name); this.dev = new Map(); for (const [n, f] of Object.entries(files)) this.dev.set(this.create(this.root, n), f); }
  read(ino, off, n) { const f = this.dev.get(ino); return f && f.read ? f.read(off, n) : new Uint8Array(0); }
  write(ino, off, bytes) { const f = this.dev.get(ino); return f && f.write ? f.write(bytes) : E.EACCES; }
}

/* ---------- name spaces ---------- */
// A channel is a file on a particular file system: { fs, ino }. A name space maps a channel (a directory the
// process can reach) to a union: the list of channels whose contents appear there, searched in order.
const chan = (fs, ino) => ({ fs, ino });
const key = (c) => `${c.fs.id}:${c.ino}`;
const clean = (path) => { const out = []; for (const p of path.split('/')) { if (!p || p === '.') continue; if (p === '..') out.pop(); else out.push(p); } return out; };

class Namespace {
  constructor(rootfs) { this.root = chan(rootfs, rootfs.root); this.mounts = new Map(); this.creates = new Set(); }
  union(c) { return this.mounts.get(key(c)) || [c]; }
  // Resolve a path, component by component. Returns { at, union, steps }, or { error, steps }; `steps` records each
  // lookup: the component, the channel it was tried in, and the result.
  walk(path) {
    let at = this.root, union = this.union(at), mounted = this.mounts.has(key(at)); const steps = [];
    for (const name of clean(path)) {
      let found = null;
      for (const c of union) {
        const r = c.fs.lookup(c.ino, name); steps.push({ name, fs: c.fs.name, ino: c.ino, result: r, mounted });
        if (r >= 0) { found = chan(c.fs, r); break; }
        if (r === E.ENOTDIR) return { error: E.ENOTDIR, steps };
      }
      if (!found) return { error: E.ENOENT, steps };
      at = found; union = this.union(at); mounted = this.mounts.has(key(at));
    }
    return { at, union, steps };
  }
  // bind(new, old, flag): what is visible at `new` becomes visible at `old`. flag: 'replace', 'before' or 'after';
  // `create` marks the bound directory as the one in which new files are made.
  bind(src, dst, flag = 'replace', { create = false } = {}) {
    const s = typeof src === 'string' ? this.walk(src) : { union: [src] }, d = this.walk(dst);
    if (s.error || d.error) return E.ENOENT;
    const cur = this.union(d.at), add = s.union;
    const next = flag === 'replace' ? [...add] : flag === 'before' ? [...add, ...cur] : [...cur, ...add];
    this.mounts.set(key(d.at), next);
    if (create) for (const c of add) this.creates.add(key(c));
    return 0;
  }
  // mount a whole file system (a server's tree) at `dst`
  mount(fs, dst, flag = 'replace', opts) { return this.bind(chan(fs, fs.root), dst, flag, opts); }
  readdir(path) {
    const r = this.walk(path); if (r.error) return r.error;
    const names = []; for (const c of r.union) { const ns = c.fs.readdir(c.ino); if (Array.isArray(ns)) for (const n of ns) if (!names.includes(n)) names.push(n); }
    return names;
  }
  // create a file: in a plain directory, there; in a union, in the first member marked for creation, and if no
  // member is marked, nowhere (−13 EACCES), as in Plan 9
  create(path) {
    const parts = clean(path), name = parts.pop(), r = this.walk('/' + parts.join('/'));
    if (r.error) return r.error;
    const target = r.union.length === 1 ? r.union[0] : r.union.find((c) => this.creates.has(key(c)));
    if (!target) return E.EACCES;
    return chan(target.fs, target.fs.create(target.ino, name));
  }
  // a child's name space starts as a copy of its parent's (Plan 9's rfork with a copied name space)
  fork() { const n = new Namespace(this.root.fs); n.root = this.root; n.mounts = new Map([...this.mounts].map(([k, v]) => [k, v.slice()])); n.creates = new Set(this.creates); return n; }
  // the tree a process sees, to a depth: [{ path, kind, from }]
  tree(path = '/', depth = 3) {
    const out = [];
    const visit = (p, d) => {
      const names = this.readdir(p); if (!Array.isArray(names)) return;
      for (const n of names.sort()) {
        const q = (p === '/' ? '' : p) + '/' + n, r = this.walk(q), c = r.union[0];
        const st = c.fs.stat(c.ino);
        out.push({ path: q, kind: st.kind, from: c.fs.name, depth: d, union: r.union.length });
        if (st.kind === 'dir' && d + 1 < depth) visit(q, d + 1);
      }
    };
    visit(path, 0); return out;
  }
}

// The 9P messages a Plan 9 kernel would send to resolve a path: one Twalk per run of components that stays on one
// server, at most 16 names per Twalk (walk(5)); a union directory or a mount point starts a new walk.
function walks(steps) {
  const runs = []; let cur = null;
  for (const s of steps) if (s.result >= 0) { if (!cur || cur.fs !== s.fs || s.mounted || cur.names.length === 16) runs.push(cur = { fs: s.fs, names: [] }); cur.names.push(s.name); }
  return runs;
}

/* ---------- a disk update, with and without a journal ---------- */
// OSTEP's example (chapter 42): appending one block to a file writes the inode (I), the data bitmap (B) and the
// data block (D). A crash leaves any subset of the writes on disk if the disk may reorder them. journal() lists
// every state a crash can leave, recovers it, and classifies the result.
const BLOCKS = ['I', 'B', 'D'];
function consistent(s) {   // s: { I, B, D } booleans after recovery: which new versions are on disk
  if (s.I && !s.D) return 'garbage';            // the inode points at a block that was never written
  if (s.I !== s.B) return s.B ? 'leak' : 'bitmap disagrees';
  return 'ok';
}
function subsets(xs) { return xs.reduce((acc, x) => acc.concat(acc.map((a) => [...a, x])), [[]]); }
// mode 'none': the three writes, in any order. mode 'journal': write TxB, I, B, D to the log in any order, then
// (after they are on disk) TxE; then write I, B, D home in any order. Recovery replays a committed transaction.
// mode 'unordered': the journal without the wait before TxE.
function journal(mode = 'none') {
  const states = [];
  if (mode === 'none') for (const sub of subsets(BLOCKS)) states.push({ written: sub, disk: { I: sub.includes('I'), B: sub.includes('B'), D: sub.includes('D') } });
  else if (mode === 'journal') {
    const log = ['TxB', 'I', 'B', 'D'];
    for (const sub of subsets(log)) states.push({ written: sub.map((x) => 'log ' + x), committed: false, cp: [] });
    for (const cp of subsets(BLOCKS)) states.push({ written: [...log.map((x) => 'log ' + x), 'log TxE', ...cp.map((x) => 'home ' + x)], committed: true, cp });
    for (const st of states) {
      const home = { I: st.cp.includes('I'), B: st.cp.includes('B'), D: st.cp.includes('D') };
      st.disk = st.committed ? { I: true, B: true, D: true } : home;   // recovery: replay if committed, else ignore the log
    }
  }
  if (mode === 'unordered') {   // the same journal without the barrier: TxE may reach the disk before the blocks it commits
    states.length = 0;
    for (const sub of subsets(['TxB', 'I', 'B', 'D', 'TxE'])) {
      const committed = sub.includes('TxB') && sub.includes('TxE');
      // replay writes home whatever the log holds; a block missing from the log is replayed as garbage
      states.push({ written: sub.map((x) => 'log ' + x), committed, cp: [], disk: committed ? { I: true, B: true, D: sub.includes('D') } : { I: false, B: false, D: false } });
    }
  }
  for (const st of states) st.result = consistent(st.disk);
  const writes = mode === 'none' ? 3 : 3 + 5;   // journal: four log blocks, the commit, then three checkpoint writes
  return { states, writes, ok: states.filter((s) => s.result === 'ok').length };
}

/* ---------- the guest interface: files for OS-4 processes ---------- */
// Files.attach(k) gives every process spawned afterwards the imports of module "fs". A process's name space is
// spawn's `ns` option; `streams` gives it slow inputs as file descriptors 3, 4, …: each { at: tick, data }.
//   open(path, len) → fd    read(fd, buf, n) → n (−11 EAGAIN if a stream has nothing yet)    write(fd, buf, n) → n
//   close(fd) → 0           poll(buf, max) → count: block until some stream is readable; its fds are written at buf
//   setup(sq, cq) → 0       enter(submit, wait) → completions waiting: take `submit` entries from the submission
//                           ring, then block until at least `wait` completions are in the completion ring
// Rings in guest memory: +0 head, +4 tail, entries from +16; 16 entries. A submission entry is 16 bytes
// (op 1 = read, fd, buf, len); a completion entry 8 bytes (the submission's index, result).
const RING = 16;
class Files {
  static attach(k, { clock = true } = {}) {
    const F = new Files(k); k.files = F; k.layers.push((p) => F.imports(p)); if (clock) k.idle = () => F.tick(); return F;
  }
  constructor(k) { this.k = k; this.time = 0; this.counters = { lookups: 0, polls: 0, reads: 0, eagain: 0, submitted: 0, completed: 0, ticks: 0 }; }
  imports(p) {
    const F = this, k = this.k;
    p.fds = [null, null, null];
    p.streams = (p.extra.streams || []).map((s, i) => ({ fd: 3 + i, at: s.at, data: te.encode(s.data), off: 0 }));
    for (const s of p.streams) p.fds[s.fd] = { stream: s };
    p.ns = p.extra.ns || null; p.pending = []; p.rings = null;
    const counted = (f) => (...a) => { k.counters.ipc++; return f(...a.slice(0, -1)); };
    const str = (ptr, len) => { ptr >>>= 0; if (ptr + len > p.m.memory.length) return null; k.copied(p, len); return td.decode(p.m.memory.slice(ptr, ptr + len)); };
    return { fs: {
      open: counted((ptr, len) => {
        const path = str(ptr, len); if (path === null) return E.EFAULT;
        if (!p.ns) return E.ENOENT;
        const r = p.ns.walk(path); F.counters.lookups += r.steps.length;
        if (r.error) return r.error;
        p.fds.push({ chan: r.at, off: 0 }); return p.fds.length - 1;
      }),
      read: counted((fd, buf, n) => {
        const f = p.fds[fd]; if (!f) return E.EBADF; F.counters.reads++;
        if (f.stream) { const s = f.stream; if (F.time < s.at || s.off >= s.data.length) { if (s.off >= s.data.length && F.time >= s.at) return 0; F.counters.eagain++; return E.EAGAIN; } return F.copyOut(p, s, buf, n); }
        const bytes = f.chan.fs.read(f.chan.ino, f.off, n); if (typeof bytes === 'number') return bytes;
        if ((buf >>> 0) + bytes.length > p.m.memory.length) return E.EFAULT;
        p.m.memory.set(bytes, buf); k.copied(p, bytes.length); f.off += bytes.length; return bytes.length;
      }),
      write: counted((fd, buf, n) => {
        const f = p.fds[fd]; if (!f || !f.chan) return E.EBADF;
        if ((buf >>> 0) + n > p.m.memory.length) return E.EFAULT;
        const bytes = p.m.memory.slice(buf, buf + n); k.copied(p, n);
        const r = f.chan.fs.write(f.chan.ino, f.off, bytes); if (r > 0) f.off += r; return r;
      }),
      close: counted((fd) => { if (!p.fds[fd]) return E.EBADF; p.fds[fd] = null; return 0; }),
      poll: counted((buf, max) => {
        F.counters.polls++;
        const ready = p.streams.filter((s) => F.time >= s.at && s.off < s.data.length);
        if (ready.length) return F.writeReady(p, ready, buf, max);
        p.wait = { kind: 'poll', buf, max }; k.event(p, 'block', { on: 'poll' }); return Machine.SUSPEND;
      }),
      setup: counted((sq, cq) => { p.rings = { sq: sq >>> 0, cq: cq >>> 0 }; return 0; }),
      enter: counted((submit, wait) => {
        if (!p.rings) return E.EINVAL;
        const dv = new DataView(p.m.memory.buffer, p.m.memory.byteOffset), sq = p.rings.sq;
        for (let i = 0; i < submit; i++) {
          const head = dv.getInt32(sq, true), at = sq + 16 + (head % RING) * 16;
          const sqe = { index: head, op: dv.getInt32(at, true), fd: dv.getInt32(at + 4, true), buf: dv.getInt32(at + 8, true), len: dv.getInt32(at + 12, true) };
          k.copied(p, 16); dv.setInt32(sq, head + 1, true); F.counters.submitted++;
          p.pending.push(sqe);
        }
        F.complete(p);
        const have = F.cqCount(p);
        if (have >= wait) return have;
        p.wait = { kind: 'enter', want: wait }; k.event(p, 'block', { on: 'completion' }); return Machine.SUSPEND;
      }),
    } };
  }
  copyOut(p, s, buf, n) {
    const bytes = s.data.subarray(s.off, s.off + n);
    if ((buf >>> 0) + bytes.length > p.m.memory.length) return E.EFAULT;
    p.m.memory.set(bytes, buf); this.k.copied(p, bytes.length); s.off += bytes.length; return bytes.length;
  }
  writeReady(p, ready, buf, max) {
    const dv = new DataView(p.m.memory.buffer, p.m.memory.byteOffset), list = ready.slice(0, max);
    list.forEach((s, i) => dv.setInt32(buf + 4 * i, s.fd, true)); this.k.copied(p, 4 * list.length);
    return list.length;
  }
  cqCount(p) { const dv = new DataView(p.m.memory.buffer, p.m.memory.byteOffset); return dv.getInt32(p.rings.cq + 4, true) - dv.getInt32(p.rings.cq, true); }
  // finish every pending read whose stream has data: copy the bytes into the guest, then post a completion entry
  complete(p) {
    const dv = new DataView(p.m.memory.buffer, p.m.memory.byteOffset), cq = p.rings.cq;
    p.pending = p.pending.filter((sqe) => {
      const f = p.fds[sqe.fd], s = f && f.stream;
      let res;
      if (!f) res = E.EBADF;
      else if (!s) { const bytes = f.chan.fs.read(f.chan.ino, f.off, sqe.len); p.m.memory.set(bytes, sqe.buf); this.k.copied(p, bytes.length); f.off += bytes.length; res = bytes.length; }
      else if (this.time >= s.at) res = this.copyOut(p, s, sqe.buf, sqe.len);
      else return true;                                  // not yet: stays pending
      const tail = dv.getInt32(cq + 4, true), at = cq + 16 + (tail % RING) * 8;
      dv.setInt32(at, sqe.index, true); dv.setInt32(at + 4, res, true); dv.setInt32(cq + 4, tail + 1, true);
      this.k.copied(p, 8); this.counters.completed++;
      return false;
    });
  }
  // Nothing can run: advance the clock to the next arrival, then wake whoever that makes ready.
  tick() {
    const next = Math.min(...this.k.procs.flatMap((p) => (p.streams || []).filter((s) => s.at > this.time).map((s) => s.at)));
    if (!isFinite(next)) return false;
    this.time = next; this.counters.ticks++;
    for (const p of this.k.procs) {
      if (!p.wait || p.m.status !== 'suspended') continue;
      if (p.wait.kind === 'poll') { const ready = p.streams.filter((s) => this.time >= s.at && s.off < s.data.length); if (ready.length) { const n = this.writeReady(p, ready, p.wait.buf, p.wait.max); p.wait = null; this.k.wake(p, n, 'readable'); } }
      else if (p.wait.kind === 'enter') { this.complete(p); const have = this.cqCount(p); if (have >= p.wait.want) { p.wait = null; this.k.wake(p, have, 'completed'); } }
    }
    return this.k.ready.length > 0 || this.tick();
  }
}

module.exports = { MemFS, DevFS, Namespace, Files, journal, walks, clean, E, RING };
