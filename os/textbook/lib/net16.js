// lib/net16.js — two OS-1-style kernels in one page, joined by a simulated network link (Chapter 16).
//
// Each Kernel runs guest programs on the teaching machine behind a table of system calls (os.open, os.read,
// os.write, os.close, os.putc, os.getc), keeps a handle table per process and stores some of the files of one
// name space. A prefix table says which node stores which part of the name space. When a process names a file
// that another node stores, its kernel makes a remote procedure call over the Net, which charges each message a
// latency plus a cost per byte on a virtual clock, can lose messages, and counts messages, bytes and round trips.
//
//   const { world } = require('book:lib/net16');
//   const w = world({ latency: 500 });             // nodes alpha and beta; /etc on alpha, /home on beta
//   const p = w.alpha.spawn(src);                  // a process whose home node is alpha
//   w.run(p, { migrate: { at: 400, to: 'beta', policy: 'transfer' } })   // run it, moving it once
//   w.net.counters                                 // { messages, bytes, roundTrips, lost, retransmissions }
const { decode, validate, Machine } = require('book:lib/machine');
const { wat } = require('book:lib/wat');

const ERR = { ENOENT: -2, EBADF: -9, EFAULT: -14, EINVAL: -22, ETIMEDOUT: -110, ESTALE: -116 };
const PROC = { OPEN: 1, READ: 2, WRITE: 3, CLOSE: 4, CWRITE: 5, CREAD: 6, SYS: 7, MIGRATE: 8 };
const PROC_NAME = Object.fromEntries(Object.entries(PROC).map(([k, v]) => [v, k]));
const SYSNO = { open: 1, read: 2, write: 3, close: 4, putc: 5, getc: 6 };
const SYS_NAME = Object.fromEntries(Object.entries(SYSNO).map(([k, v]) => [v, k]));
const NONE = new Uint8Array(0);
const enc = (s) => new TextEncoder().encode(s), dec = (b) => new TextDecoder().decode(b);

// seeded randomness (mulberry32), so that every lossy run is repeatable
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* ---------- the wire format: every message is bytes ---------- */
// call:  kind 1 (1 byte) · call id (4) · server epoch (4) · procedure (1) · argument count (1) · arguments (4 each)
//        · payload length (4) · payload                                          15 + 4 × arguments + payload bytes
// reply: kind 2 (1 byte) · call id (4) · result (4) · payload length (4) · payload        13 + payload bytes
const CALL_HEADER = 15, REPLY_HEADER = 13;
function encodeCall({ id, epoch = 0, proc, args = [], payload = NONE }) {
  const b = new Uint8Array(CALL_HEADER + 4 * args.length + payload.length), v = new DataView(b.buffer);
  b[0] = 1; v.setUint32(1, id, true); v.setUint32(5, epoch, true); b[9] = proc; b[10] = args.length;
  args.forEach((a, i) => v.setInt32(11 + 4 * i, a, true));
  v.setUint32(11 + 4 * args.length, payload.length, true); b.set(payload, CALL_HEADER + 4 * args.length);
  return b;
}
function encodeReply({ id, result, payload = NONE }) {
  const b = new Uint8Array(REPLY_HEADER + payload.length), v = new DataView(b.buffer);
  b[0] = 2; v.setUint32(1, id, true); v.setInt32(5, result, true); v.setUint32(9, payload.length, true); b.set(payload, REPLY_HEADER);
  return b;
}
function decodeMessage(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b[0] === 1) {
    const n = b[10], args = []; for (let i = 0; i < n; i++) args.push(v.getInt32(11 + 4 * i, true));
    const len = v.getUint32(11 + 4 * n, true);
    return { kind: 'call', id: v.getUint32(1, true), epoch: v.getUint32(5, true), proc: b[9], args, payload: b.slice(CALL_HEADER + 4 * n, CALL_HEADER + 4 * n + len) };
  }
  return { kind: 'reply', id: v.getUint32(1, true), result: v.getInt32(5, true), payload: b.slice(REPLY_HEADER, REPLY_HEADER + v.getUint32(9, true)) };
}

/* ---------- the link ---------- */
// One message from one node to another takes latency + perByte × length microseconds of virtual time. With
// probability `loss` it is lost; a message to a node that has crashed is lost too. The protocol decides what a
// caller does about a lost message: 'maybe' sends once; 'at-least-once' retransmits after a timeout and the server
// executes every copy it receives; 'at-most-once' retransmits with the same call id and the server, which keeps
// each client's last call id and reply, resends the reply instead of executing the call again (Birrell and Nelson).
class Net {
  constructor({ latency = 500, perByte = 1, loss = 0, seed = 1, protocol = 'at-most-once', tries = 5, timeout, drop = [] } = {}) {
    Object.assign(this, { latency, perByte, loss, protocol, tries, drop });
    this.timeout = timeout ?? 4 * latency;
    this.random = rng(seed); this.clock = 0; this.nodes = {}; this.log = []; this.nextId = 0; this.nextPid = 1;
    this.counters = { messages: 0, bytes: 0, roundTrips: 0, lost: 0, retransmissions: 0 };
    this.prefixes = [['/etc/', 'alpha'], ['/home/', 'beta']];
    this.crash = null;            // { node, after, downFor }: the node crashes after executing its after-th call
  }
  attach(k) { this.nodes[k.name] = k; k.net = this; return k; }
  // which node stores a path: the longest prefix that matches (Sprite's prefix table, one name space for all)
  owner(path) { let best = null; for (const [p, n] of this.prefixes) if (path.startsWith(p) && (!best || p.length > best[0].length)) best = [p, n]; return best ? best[1] : null; }
  transmit(from, to, bytes, info) {
    const dst = this.nodes[to];
    if (dst.down && this.clock >= dst.restartAt) dst.restart();
    const t0 = this.clock, t1 = t0 + this.latency + this.perByte * bytes.length;
    const lost = this.drop.includes(this.counters.messages + 1) || (this.loss > 0 && this.random() < this.loss) || dst.down;
    this.counters.messages++; this.counters.bytes += bytes.length; if (lost) this.counters.lost++;
    this.log.push({ kind: 'msg', from, to, t0, t1, bytes: bytes.length, lost, ...info });
    if (!lost) this.clock = t1;
    return !lost;
  }
  // a remote procedure call: the client side of the RPC runtime
  call(from, to, proc, args = [], payload = NONE, epoch) {
    const srv = this.nodes[to], id = ++this.nextId;
    if (srv.down && this.clock >= srv.restartAt) srv.restart();
    const msg = encodeCall({ id, epoch: epoch ?? srv.epoch, proc, args, payload });
    const tries = this.protocol === 'maybe' ? 1 : this.tries;
    for (let attempt = 0; attempt < tries; attempt++) {
      const tSend = this.clock;
      this.counters.roundTrips++; if (attempt) this.counters.retransmissions++;
      if (this.transmit(from, to, msg, { type: 'call', id, proc: PROC_NAME[proc], args: args.slice(), attempt })) {
        const reply = srv.receive(from, msg);
        if (reply && this.transmit(to, from, reply, { type: 'reply', id, proc: PROC_NAME[proc], result: decodeMessage(reply).result })) return decodeMessage(reply);
      }
      this.clock = Math.max(this.clock, tSend + this.timeout);
      this.log.push({ kind: 'timeout', node: from, t: this.clock, id, proc: PROC_NAME[proc], attempt });
    }
    this.log.push({ kind: 'failed', node: from, t: this.clock, id, proc: PROC_NAME[proc] });
    return { result: ERR.ETIMEDOUT, payload: NONE, failed: true };
  }
  stats() { return { ...this.counters, time: this.clock }; }
}

/* ---------- the console device ---------- */
function makeConsole(input = '') {
  let i = 0; const out = [];
  return { out, putc(c) { out.push(c & 255); }, getc() { return i < input.length ? input.charCodeAt(i++) & 255 : -1; }, text() { return String.fromCharCode(...out); } };
}

/* ---------- a kernel ---------- */
class Kernel {
  constructor(name, { files = {}, input = '' } = {}) {
    this.name = name; this.files = new Map(Object.entries(files).map(([p, s]) => [p, Array.from(enc(s))]));
    this.con = makeConsole(input);
    this.epoch = 1; this.down = false; this.restartAt = 0;
    this.openFiles = new Map(); this.nextRef = 1;    // server state: files opened by any client, by reference number
    this.rpcTable = new Map();                       // at-most-once: each client's last call id and its reply
    this.deputies = new Map();                       // home-node records of processes that run elsewhere (§16.8)
    this.procs = new Map(); this.served = 0;
  }
  restart() { this.down = false; this.net.log.push({ kind: 'restart', node: this.name, t: this.net.clock, epoch: this.epoch }); }
  crashNow(downFor) {
    // volatile state is lost: open files, the at-most-once table, deputies; the files themselves survive
    this.down = true; this.restartAt = this.net.clock + downFor; this.epoch++;
    this.openFiles.clear(); this.rpcTable.clear(); this.deputies.clear();
    this.net.log.push({ kind: 'crash', node: this.name, t: this.net.clock });
  }
  // the server side of the RPC runtime: drop duplicates (at-most-once), reject a stale epoch, execute, reply
  receive(from, bytes) {
    const m = decodeMessage(bytes), net = this.net, seen = this.rpcTable.get(from);
    if (net.protocol === 'at-most-once' && seen && seen.id === m.id) { net.log.push({ kind: 'duplicate', node: this.name, t: net.clock, id: m.id }); return seen.reply; }
    const r = m.epoch !== this.epoch ? { result: ERR.ESTALE } : this.serve(from, m.proc, m.args, m.payload);
    const reply = encodeReply({ id: m.id, result: r.result, payload: r.payload || NONE });
    if (net.protocol === 'at-most-once') this.rpcTable.set(from, { id: m.id, reply });
    net.log.push({ kind: 'exec', node: this.name, t: net.clock, id: m.id, proc: PROC_NAME[m.proc], result: r.result });
    this.served++;
    if (net.crash && net.crash.node === this.name && this.served === net.crash.after) { this.crashNow(net.crash.downFor ?? 10000); return null; }
    return reply;
  }
  // the server procedures: what a remote client may ask of this node
  serve(from, proc, args, payload) {
    if (proc === PROC.OPEN) {
      const path = dec(payload); if (!this.files.has(path)) return { result: ERR.ENOENT };
      const ref = this.nextRef++; this.openFiles.set(ref, { path, pos: 0 }); return { result: ref };
    }
    if (proc === PROC.READ || proc === PROC.WRITE || proc === PROC.CLOSE) {
      const f = this.openFiles.get(args[0]); if (!f) return { result: ERR.EBADF };
      const data = this.files.get(f.path);
      if (proc === PROC.READ) { const out = Uint8Array.from(data.slice(f.pos, f.pos + Math.max(0, args[1]))); f.pos += out.length; return { result: out.length, payload: out }; }
      if (proc === PROC.WRITE) { for (let i = 0; i < payload.length; i++) data[f.pos + i] = payload[i]; f.pos += payload.length; return { result: payload.length }; }
      this.openFiles.delete(args[0]); return { result: 0 };
    }
    if (proc === PROC.CWRITE) { for (const c of payload) this.con.putc(c); return { result: payload.length }; }
    if (proc === PROC.CREAD) { const out = []; for (let i = 0; i < args[0]; i++) { const c = this.con.getc(); if (c < 0) break; out.push(c); } return { result: args[0] === 1 && !out.length ? -1 : out.length, payload: Uint8Array.from(out) }; }
    if (proc === PROC.SYS) {          // a system call forwarded from where the process runs to its home node
      const rec = this.deputies.get(args[0]); if (!rec) return { result: ERR.ESTALE };
      return this.exec(rec, SYS_NAME[args[1]], args.slice(2), payload);
    }
    if (proc === PROC.MIGRATE) { const p = this.adopt(payload); return { result: p.pid }; }
    return { result: ERR.EINVAL };
  }
  // a request to a node: a procedure call if it is this node, a remote procedure call if it is another
  request(node, proc, args, payload = NONE, epoch) {
    if (node === this.name) return this.serve(this.name, proc, args, payload);
    return this.net.call(this.name, node, proc, args, payload, epoch);
  }
  // a system call, executed against the process record that holds its handle table
  exec(rec, name, ints, data) {
    const H = rec.handles, h = H[ints[0]];
    if (name === 'open') {
      const path = dec(data), node = this.net.owner(path); if (!node) return { result: ERR.ENOENT };
      const epoch = this.net.nodes[node].epoch, r = this.request(node, PROC.OPEN, [], data);
      if (r.result < 0) return r;
      let fd = 3; while (H[fd]) fd++;
      H[fd] = { kind: 'file', node, ref: r.result, epoch, path }; return { result: fd };
    }
    if (name === 'putc') { const r = H[1] ? this.request(H[1].node, PROC.CWRITE, [], Uint8Array.of(ints[0])) : {}; return { result: 0, failed: !!r.failed }; }
    if (name === 'getc') return { result: H[0] ? this.request(H[0].node, PROC.CREAD, [1]).result : -1 };
    if (!h) return { result: ERR.EBADF };
    if (h.kind === 'console') {
      if (name === 'write') return this.request(h.node, PROC.CWRITE, [], data);
      if (name === 'read') return this.request(h.node, PROC.CREAD, [ints[1]]);
      if (name === 'close') { H[ints[0]] = null; return { result: 0 }; }
    }
    if (name === 'read') return this.request(h.node, PROC.READ, [h.ref, ints[1]], NONE, h.epoch);
    if (name === 'write') return this.request(h.node, PROC.WRITE, [h.ref], data, h.epoch);
    if (name === 'close') { const r = this.request(h.node, PROC.CLOSE, [h.ref], NONE, h.epoch); H[ints[0]] = null; return r; }
    return { result: ERR.EINVAL };
  }
  // the system-call table a process on this kernel imports. Copy-in and copy-out happen here, where its memory is.
  imports(p) {
    const k = this;
    // a system call: executed here or forwarded home; `then` copies results into guest memory before the call is
    // logged, so that the log's counters include its bytes copied
    const sys = (name, ints, data = NONE, then) => {
      const local = !(p.policy === 'home' && p.home !== k.name);
      const t = k.net.clock, rt = k.net.counters.roundTrips;
      k.net.log.push({ kind: 'enter', node: k.name, pid: p.pid, name, args: ints.slice(), t, step: p.machine ? p.machine.counters.steps : 0, forwarded: !local });
      const r = local ? k.exec(p.rec, name, ints, data) : k.net.call(k.name, p.home, PROC.SYS, [p.pid, SYSNO[name], ...ints], data);
      if (then) then(r);
      k.net.log.push({ kind: 'sys', node: k.name, pid: p.pid, name, args: ints.slice(), result: r.result, failed: !!r.failed, t, t1: k.net.clock, roundTrips: k.net.counters.roundTrips - rt, step: p.machine ? p.machine.counters.steps : 0, forwarded: !local });
      return r;
    };
    const fits = (ptr, n) => ptr >= 0 && n >= 0 && (ptr >>> 0) + (n >>> 0) <= p.machine.memory.length;
    const copyIn = (ptr, n) => { if (!fits(ptr, n)) return null; p.stats.bytesCopied += n; return p.machine.memory.slice(ptr, ptr + n); };
    const copyOut = (ptr, bytes) => { p.machine.memory.set(bytes, ptr); p.stats.bytesCopied += bytes.length; };
    return { os: {
      putc: (c) => { sys('putc', [c & 255]); },
      getc: () => sys('getc', []).result,
      open: (ptr, n) => { const d = copyIn(ptr, n); return d ? sys('open', [], d).result : ERR.EFAULT; },
      read: (fd, ptr, n) => { if (!fits(ptr, n)) return ERR.EFAULT; return sys('read', [fd, n], NONE, (r) => { if (r.result > 0) copyOut(ptr, r.payload); }).result; },
      write: (fd, ptr, n) => { const d = copyIn(ptr, n); return d ? sys('write', [fd], d).result : ERR.EFAULT; },
      close: (fd) => sys('close', [fd]).result,
    } };
  }
  // load a program as a new process whose home node is this one; handles 0, 1, 2 are this node's console
  spawn(src, { fuel = 1000000 } = {}) {
    const code = typeof src === 'string' ? wat(src) : src, mod = decode(code), v = validate(mod);
    if (!v.ok) throw new Error(`rejected: ${v.error}`);
    const con = { kind: 'console', node: this.name };
    const p = { pid: this.net.nextPid++, home: this.name, kernel: this, code, mod, policy: null, rec: { handles: [con, { ...con }, { ...con }] }, stats: { bytesCopied: 0 } };
    p.machine = new Machine(mod, this.imports(p), { fuel });
    p.machine.call('_start');
    this.procs.set(p.pid, p);
    return p;
  }
  // the target side of a migration: rebuild the process from the bytes of its image
  adopt(bytes) {
    const img = decodeImage(bytes);
    const mod = decode(img.code);
    const p = { pid: img.pid, home: img.home, kernel: this, code: img.code, mod, policy: img.policy, rec: img.handles ? { handles: img.handles } : null, stats: { bytesCopied: img.bytesCopied } };
    p.machine = Machine.restore(mod, this.imports(p), img.snap, { fuel: img.snap.fuel });
    this.procs.set(p.pid, p);
    return p;
  }
}

/* ---------- a process image: what moves when a process migrates ---------- */
// The image is bytes: a header, the code, the memory, the registers (value stack, frames with their locals and
// open blocks, globals, counters) and, unless the handle table stays at home, the kernel state (the handle table).
// memory: 'all' sends every byte of linear memory; 'changed' sends only the runs of bytes that differ from the
// memory the code itself would start with (its data segments over zeros), which the target can rebuild.
function initialMemory(mod) { const m = new Uint8Array(mod.memory ? mod.memory.min * 65536 : 0); for (const d of mod.datas) m.set(d.bytes, d.offset); return m; }
function encodeImage({ pid, home, policy, code, snap, handles, bytesCopied = 0 }, { memory = 'all' } = {}) {
  const parts = { header: [], code: [], memory: [], registers: [], kernel: [] };
  const u32 = (k, v) => { const p = parts[k]; p.push(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255); };
  const str = (k, s) => { const b = enc(s); parts[k].push(b.length, ...b); };
  u32('header', pid); str('header', home); parts.header.push({ home: 1, transfer: 2 }[policy] || 0, memory === 'all' ? 1 : 2); u32('header', bytesCopied);
  u32('code', code.length); for (const b of code) parts.code.push(b);
  const mem = Uint8Array.from(snap.memory);
  if (memory === 'all') { u32('memory', mem.length); for (const b of mem) parts.memory.push(b); }
  else {
    const base = initialMemory(decode(code)), runs = [];
    for (let i = 0; i < mem.length;) { if (mem[i] === base[i]) { i++; continue; } let j = i; while (j < mem.length && mem[j] !== base[j]) j++; runs.push([i, j]); i = j; }
    u32('memory', mem.length); u32('memory', runs.length);
    for (const [a, b] of runs) { u32('memory', a); u32('memory', b - a); for (let i = a; i < b; i++) parts.memory.push(mem[i]); }
  }
  const R = (v) => u32('registers', v);
  R(snap.globals.length); snap.globals.forEach(R);
  R(snap.stack.length); snap.stack.forEach(R);
  R(snap.frames.length);
  for (const f of snap.frames) { R(f.func); R(f.pc); R(f.base); R(f.arity); R(f.locals.length); f.locals.forEach(R); R(f.labels.length); for (const l of f.labels) { R(l.pc); R(l.height); R(l.arity); } }
  R(snap.counters.steps); R(snap.counters.crossings); R(snap.fuel ?? 0);
  if (handles) {
    u32('kernel', handles.length);
    for (const h of handles) { parts.kernel.push(!h ? 0 : h.kind === 'console' ? 1 : 2); if (!h) continue; str('kernel', h.node); u32('kernel', h.ref ?? 0); u32('kernel', h.epoch ?? 0); str('kernel', h.path ?? ''); }
  }
  const sizes = Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v.length]));
  const all = new Uint8Array(Object.values(sizes).reduce((a, b) => a + b, 0) + 4 * 5);
  const v = new DataView(all.buffer); let at = 20;
  Object.values(sizes).forEach((s, i) => v.setUint32(4 * i, s, true));
  for (const p of Object.values(parts)) { all.set(p, at); at += p.length; }
  sizes.header += 20;            // the five section lengths count as header
  return { bytes: all, sizes };
}
function decodeImage(all) {
  const v = new DataView(all.buffer, all.byteOffset, all.byteLength), sizes = [0, 1, 2, 3, 4].map((i) => v.getUint32(4 * i, true));
  let at = 20; const sec = sizes.map((s) => { const b = all.subarray(at, at + s); at += s; return b; });
  const reader = (b) => { let i = 0; const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); return { u32: () => { const x = dv.getInt32(i, true); i += 4; return x; }, u8: () => b[i++], str: () => { const n = b[i++]; const s = dec(b.subarray(i, i + n)); i += n; return s; }, bytes: (n) => { const s = b.slice(i, i + n); i += n; return s; }, get done() { return i >= b.length; } }; };
  const H = reader(sec[0]), pid = H.u32(), home = H.str(), policy = [null, 'home', 'transfer'][H.u8()], memMode = H.u8(), bytesCopied = H.u32();
  const C = reader(sec[1]), code = C.bytes(C.u32());
  const M = reader(sec[2]); let memory;
  if (memMode === 1) memory = M.bytes(M.u32());
  else { const n = M.u32(); memory = initialMemory(decode(code)); if (memory.length !== n) memory = new Uint8Array(n); for (let r = M.u32(); r--;) { const a = M.u32(), len = M.u32(); memory.set(M.bytes(len), a); } }
  const Rr = reader(sec[3]), R = () => Rr.u32();
  const globals = Array.from({ length: R() }, R), stack = Array.from({ length: R() }, R), frames = [];
  for (let n = R(); n--;) { const func = R(), pc = R(), base = R(), arity = R(); const locals = Array.from({ length: R() }, R); const labels = Array.from({ length: R() }, () => ({ pc: R(), height: R(), arity: R() })); frames.push({ func, pc, base, arity, locals, labels }); }
  const counters = { steps: R(), crossings: R() }, fuel = R();
  let handles = null;
  if (sec[4].length) { const K = reader(sec[4]); handles = []; for (let n = K.u32(); n--;) { const kind = K.u8(); if (!kind) { handles.push(null); continue; } const node = K.str(), ref = K.u32(), epoch = K.u32(), path = K.str(); handles.push(kind === 1 ? { kind: 'console', node } : { kind: 'file', node, ref, epoch, path }); } }
  return { pid, home, policy, code, bytesCopied, handles, snap: { memory: Array.from(memory), globals, stack, frames, counters, status: 'running', result: undefined, pending: null, fuel } };
}

// Move a running process to another node. It is frozen between two instructions; its image goes to the target in
// one MIGRATE call; the target rebuilds it and it continues there. Under 'home' its handle table stays behind on
// the home node, which executes every later system call for it (a deputy, as in MOSIX and Condor); under
// 'transfer' the table moves, file handles keep working because they name the node that stores the file, and only
// the console, which is attached to the home node, is reached by forwarding (as in Sprite).
function migrate(p, to, policy = 'transfer', { memory = 'all' } = {}) {
  const from = p.kernel, net = from.net;
  const snap = p.machine.snapshot();
  const img = encodeImage({ pid: p.pid, home: p.home, policy, code: p.code, snap, handles: policy === 'home' ? null : (p.rec || { handles: [] }).handles, bytesCopied: p.stats.bytesCopied }, { memory });
  const t0 = net.clock, rt0 = net.counters.roundTrips;
  net.log.push({ kind: 'freeze', node: from.name, pid: p.pid, t: t0, step: snap.counters.steps, sizes: img.sizes, bytes: img.bytes.length, policy, to });
  if (policy === 'home' && p.rec) from.deputies.set(p.pid, p.rec);
  const r = from.request(to, PROC.MIGRATE, [], img.bytes);
  from.procs.delete(p.pid); p.machine.status = 'migrated';
  const q = net.nodes[to].procs.get(r.result);
  net.log.push({ kind: 'migrate', from: from.name, to, t: t0, t1: net.clock, pid: p.pid, policy, sizes: img.sizes, bytes: img.bytes.length, step: snap.counters.steps, roundTrips: net.counters.roundTrips - rt0 });
  return q;
}

// The standard two-node world of the chapter: alpha has the user's console and /etc; beta stores /home.
const NOTES = [
  'Reading list for the distributed systems seminar.',
  'Birrell and Nelson: RPC, stubs, call ids, at most once.',
  'Amoeba: a processor pool, capabilities of 128 bits.',
  'V: a fast kernel, everything else in servers.',
  'Sprite: one name space, migration with a home machine.',
  'Mach: tasks, threads, ports and messages.',
  'MOSIX: a deputy at home, the body elsewhere.',
  'Condor: idle workstations, checkpoints, a shadow.',
  'Question for Thursday: what stays behind?',
].join('\n') + '\n';
const THESIS = Array.from({ length: 128 }, (_, i) => `Line ${String(i + 1).padStart(3, '0')} of a thesis draft.`.padEnd(31, ' ') + '\n').join('');
const LOG = Array.from({ length: 12 }, (_, i) => `job ${String(i + 1).padStart(2, '0')} done on ${i % 3 ? 'beta' : 'alpha'}`).join('\n') + '\n';
function world(opts = {}) {
  const net = new Net(opts);
  const alpha = net.attach(new Kernel('alpha', { files: { '/etc/motd': 'Welcome to alpha.\n' }, input: opts.input || '' }));
  const beta = net.attach(new Kernel('beta', { files: { '/home/ada/notes.txt': NOTES, '/home/ada/log.txt': LOG, '/home/ada/journal.txt': '', '/home/ada/thesis.txt': THESIS, '/home/bob/diary.txt': 'Dear diary.\n' } }));
  // run a process to completion, moving it once when its step count reaches migrate.at
  const run = (p, { migrate: mg } = {}) => {
    let moved = false;
    while (p.machine.running) {
      if (mg && !moved && p.machine.counters.steps >= mg.at) { p = migrate(p, mg.to, mg.policy, mg); moved = true; continue; }
      p.machine.step();
    }
    return p;
  };
  return { net, alpha, beta, run, nodes: net.nodes };
}

module.exports = { Net, Kernel, world, migrate, encodeImage, decodeImage, encodeCall, encodeReply, decodeMessage, initialMemory, ERR, PROC, SYSNO, CALL_HEADER, REPLY_HEADER, NOTES, LOG, THESIS, rng };
