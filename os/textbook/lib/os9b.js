// lib/os9b.js — OS-9b (Chapter 18): moving a running process between kernels and between engines.
//
// Two nodes, alpha and beta, each with a kernel in the style of OS-1: files, a console, a handle table per process,
// and the system calls os.open, os.read, os.write, os.close, os.putc and os.getc. The link between them costs
// L + b·m microseconds per message of m bytes, as in Chapter 16. A process moves in four parts:
//   code    by content: every function body and the rest of the module are named by their SHA-256; the target says
//           which hashes it lacks and receives only those, and checks every one it receives;
//   state   by snapshot: changed memory, globals, the value stack, and the frames, each frame naming its function by
//           hash (a static pointer) with its instruction index, locals and open blocks;
//   check   the target validates the state against the code before it runs anything (a migrated state is untrusted);
//   handles by rebinding: each handle is reconnected on arrival, to a local resource of the same name if the target
//           has one, otherwise to the old one through the link (a proxy).
// A process on the teaching machine can move between any two instructions. A process on the host's engine cannot
// show its stack, so it can move only between two calls of its export tick(), when its state is memory and globals.
//
//   const { world } = require('book:lib/os9b');
//   const w = world({ replicas: ['/home/ada/log.txt'] });
//   const p = w.alpha.spawn(src);  w.runTo(p, 1000);  const r = w.migrate(p, 'beta');  w.finish(r.proc);
const { decode, validate, Machine, PAGE } = require('book:lib/machine');
const { wat } = require('book:lib/wat');

const ERR = { ENOENT: -2, EBADF: -9, EFAULT: -14 };
const enc = (s) => new TextEncoder().encode(s), dec = (b) => new TextDecoder().decode(b);

/* ---------- SHA-256 (FIPS 180-4), synchronous, for content addresses ---------- */
const K256 = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
function sha256(data) {
  const n = data.length, total = ((n + 9 + 63) >> 6) << 6, m = new Uint8Array(total); m.set(data); m[n] = 0x80;
  const dv = new DataView(m.buffer); dv.setUint32(total - 4, (n * 8) >>> 0); dv.setUint32(total - 8, Math.floor(n / 0x20000000));
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]), W = new Uint32Array(64);
  const rotr = (x, k) => (x >>> k) | (x << (32 - k));
  for (let o = 0; o < total; o += 64) {
    for (let i = 0; i < 16; i++) W[i] = dv.getUint32(o + 4 * i);
    for (let i = 16; i < 64; i++) { const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3), s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10); W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0; }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K256[i] + W[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  return Array.from(H, (x) => x.toString(16).padStart(8, '0')).join('');
}
const hexBytes = (h) => Uint8Array.from(h.match(/../g).map((x) => parseInt(x, 16)));
const short = (h) => h.slice(0, 8);

/* ---------- content-addressed code: a module as a skeleton and its function bodies ---------- */
function uleb(bytes, p) { let r = 0, s = 0, b; do { b = bytes[p++]; r |= (b & 0x7f) << s; s += 7; } while (b & 0x80); return [r >>> 0, p]; }
function lebOut(v) { const o = []; do { let b = v & 0x7f; v >>>= 7; if (v) b |= 0x80; o.push(b); } while (v); return o; }
function rawSections(bytes) { const out = []; let p = 8; while (p < bytes.length) { const id = bytes[p], [size, q] = uleb(bytes, p + 1); out.push({ id, start: p, bodyAt: q, end: q + size }); p = q + size; } return out; }
const typeKey = (t) => `(${t.params.join(',')})->(${t.results.join(',')})`;
// split: the skeleton is the module without its code section; each function body is hashed with its type
function splitModule(code) {
  const mod = decode(code), secs = rawSections(code), cs = secs.find((s) => s.id === 10);
  const parts = [code.slice(0, 8)]; for (const s of secs) if (s.id !== 10) parts.push(code.slice(s.start, s.end));
  const skeleton = concat(parts), funcs = [];
  if (cs) { let [n, p] = uleb(code, cs.bodyAt); for (let i = 0; i < n; i++) { const [size, q] = uleb(code, p); const body = code.slice(q, q + size); const type = mod.types[mod.funcs[i].type]; funcs.push({ hash: sha256(concat([enc(typeKey(type) + '|'), body])), body, type, index: mod.imports.length + i }); p = q + size; } }
  return { skeleton, skeletonHash: sha256(skeleton), funcs, mod };
}
// assemble: put the code section back, before the first section that must follow it
function assemble(skeleton, bodies) {
  const secs = rawSections(skeleton), code = [...lebOut(bodies.length)]; for (const b of bodies) code.push(...lebOut(b.length), ...b);
  const section = Uint8Array.from([10, ...lebOut(code.length), ...code]);
  const parts = [skeleton.slice(0, 8)]; let placed = false;
  for (const s of secs) { if (!placed && s.id > 10) { parts.push(section); placed = true; } parts.push(skeleton.slice(s.start, s.end)); }
  if (!placed && bodies.length) parts.push(section);
  return concat(parts);
}
function concat(parts) { const n = parts.reduce((a, p) => a + p.length, 0), o = new Uint8Array(n); let at = 0; for (const p of parts) { o.set(p, at); at += p.length; } return o; }

/* ---------- the state of a process, as bytes ---------- */
// header: status (1) · pending result count (1) · steps (4) · crossings (4); memory; globals; stack; frames, each
// with its function's hash (32 bytes: a static pointer), pc, base, arity, locals and labels. All integers 4 bytes.
function initialMemory(mod) { const m = new Uint8Array(mod.memory ? mod.memory.min * PAGE : 0); for (const d of mod.datas) m.set(d.bytes, d.offset); return m; }
const STATUS = ['running', 'suspended', 'done'];
function encodeState(snap, mod, hashOf, { memory = 'changed' } = {}) {
  const parts = { header: [], memory: [], registers: [] };
  const u32 = (k, v) => parts[k].push(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255);
  parts.header.push(STATUS.indexOf(snap.status), snap.pending ? snap.pending.arity : 255); u32('header', snap.counters.steps); u32('header', snap.counters.crossings);
  const mem = snap.memory;
  if (memory === 'all') { parts.memory.push(1); u32('memory', mem.length); for (const b of mem) parts.memory.push(b); }
  else {
    const base = initialMemory(mod), runs = [];
    for (let i = 0; i < mem.length;) { if (mem[i] === (base[i] || 0)) { i++; continue; } let j = i; while (j < mem.length && mem[j] !== (base[j] || 0)) j++; runs.push([i, j]); i = j; }
    parts.memory.push(2); u32('memory', mem.length); u32('memory', runs.length);
    for (const [a, b] of runs) { u32('memory', a); u32('memory', b - a); for (let i = a; i < b; i++) parts.memory.push(mem[i]); }
  }
  const R = (v) => u32('registers', v);
  R(snap.globals.length); snap.globals.forEach(R); R(snap.stack.length); snap.stack.forEach(R); R(snap.frames.length);
  for (const f of snap.frames) { for (const b of hexBytes(hashOf(f.func))) parts.registers.push(b); R(f.pc); R(f.base); R(f.arity); R(f.locals.length); f.locals.forEach(R); R(f.labels.length); for (const l of f.labels) { R(l.pc); R(l.height); R(l.arity); } }
  const sizes = Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v.length]));
  return { bytes: Uint8Array.from([...parts.header, ...parts.memory, ...parts.registers]), sizes };
}
// decoding reads untrusted bytes: every read is bounds-checked, and every function hash must name a function
function decodeState(bytes, mod, indexOf) {
  let p = 0; const need = (n) => { if (p + n > bytes.length) throw new Error(`the state ends early, at byte ${p}`); };
  const u8 = () => { need(1); return bytes[p++]; }, u32 = () => { need(4); const v = bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16) | (bytes[p + 3] << 24); p += 4; return v; };
  const count = (what, max) => { const n = u32(); if (n < 0 || n > max) throw new Error(`${what} count ${n} is impossible`); return n; };
  const status = STATUS[u8()]; if (!status) throw new Error('unknown status'); const ar = u8(); const steps = u32(), crossings = u32();
  const mode = u8(), len = u32(); if (len < 0 || len > 1024 * PAGE) throw new Error(`memory of ${len} bytes is impossible`);
  let memory;
  if (mode === 1) { need(len); memory = bytes.slice(p, p + len); p += len; }
  else if (mode === 2) { const base = initialMemory(mod); memory = new Uint8Array(len); memory.set(base.subarray(0, Math.min(len, base.length))); for (let r = count('memory run', len); r--;) { const a = u32(), n = u32(); if (a < 0 || n < 0 || a + n > len) throw new Error(`a memory run at ${a} of ${n} bytes does not fit`); need(n); memory.set(bytes.subarray(p, p + n), a); p += n; } }
  else throw new Error('unknown memory encoding');
  const globals = Array.from({ length: count('global', 1e5) }, u32), stack = Array.from({ length: count('stack value', 1e6) }, u32), frames = [];
  for (let n = count('frame', 1e4); n--;) {
    need(32); const h = Array.from(bytes.subarray(p, p + 32), (b) => b.toString(16).padStart(2, '0')).join(''); p += 32;
    const func = indexOf(h); if (func === undefined) throw new Error(`frame names function ${short(h)}, which the code does not contain`);
    const pc = u32(), base = u32(), arity = u32(), locals = Array.from({ length: count('local', 1e5) }, u32);
    const labels = Array.from({ length: count('label', 1e5) }, () => ({ pc: u32(), height: u32(), arity: u32() }));
    frames.push({ func, pc, base, arity, locals, labels });
  }
  if (p !== bytes.length) throw new Error(`${bytes.length - p} bytes follow the state`);
  return { memory: Array.from(memory), globals, stack, frames, counters: { steps, crossings }, status, result: undefined, pending: status === 'suspended' ? { arity: ar } : null };
}

/* ---------- validating a received state against its code ---------- */
// Everything Machine.restore trusts, checked: frames name defined functions; each frame stops at an instruction
// boundary just after a call (or anywhere, for the top frame); its locals have the function's count; its open blocks
// are exactly the blocks that enclose the stop, with the heights validation computed; its part of the value stack
// has the height validation computed; values are i32; memory and globals have legal sizes; immutable globals keep
// their values; a suspended process is suspended in a call of an import.
function validateState(snap, mod) {
  const v = validate(mod, { trace: true }); if (!v.ok) return { ok: false, error: `the code does not validate: ${v.error}` };
  const after = new Map(); for (const t of v.trace) after.set(`${t.func}:${t.pc}`, t.stack.length);
  const heightBefore = (fi, pc) => (pc === 0 ? 0 : after.get(`${fi}:${pc - 1}`));
  const isI32 = (x) => Number.isInteger(x) && x >= -2147483648 && x <= 2147483647;
  const fail = (error) => ({ ok: false, error });
  if (!['running', 'suspended', 'done'].includes(snap.status)) return fail(`status ${snap.status} cannot be resumed`);
  const minLen = mod.memory ? mod.memory.min * PAGE : 0, maxLen = mod.memory ? (mod.memory.max ?? 65536) * PAGE : 0;
  if (snap.memory.length % PAGE || snap.memory.length < minLen || snap.memory.length > maxLen) return fail(`memory of ${snap.memory.length} bytes: the module declares ${minLen / PAGE} page${minLen === PAGE ? '' : 's'}`);
  if (snap.globals.length !== mod.globals.length) return fail(`${snap.globals.length} globals: the module has ${mod.globals.length}`);
  for (let i = 0; i < mod.globals.length; i++) { if (!isI32(snap.globals[i])) return fail(`global ${i} is not an i32`); if (!mod.globals[i].mut && snap.globals[i] !== mod.globals[i].init) return fail(`global ${i} is immutable and was ${mod.globals[i].init}, not ${snap.globals[i]}`); }
  if (!snap.stack.every(isI32)) return fail('a stack value is not an i32');
  if (snap.status === 'done') return snap.frames.length || snap.stack.length ? fail('a finished process has frames') : { ok: true };
  if (!snap.frames.length) return fail('a running process has no frames');
  for (let k = 0; k < snap.frames.length; k++) {
    const fr = snap.frames[k], top = k === snap.frames.length - 1, fi = fr.func;
    if (fi < mod.imports.length || fi >= mod.imports.length + mod.funcs.length) return fail(`frame ${k} names function ${fi}, which is not defined in the module`);
    const f = mod.funcs[fi - mod.imports.length], t = mod.types[f.type], where = `frame ${k} (${mod.funcName(fi)}, pc ${fr.pc})`;
    if (!(fr.pc >= 0 && fr.pc < f.code.length)) return fail(`${where}: pc is outside the function, which has ${f.code.length} instructions`);
    if (fr.locals.length !== t.params.length + f.locals.length || !fr.locals.every(isI32)) return fail(`${where}: ${fr.locals.length} locals, the function has ${t.params.length + f.locals.length}`);
    if (fr.arity !== t.results.length) return fail(`${where}: arity ${fr.arity}, the function returns ${t.results.length}`);
    if (k === 0 ? fr.base !== 0 : fr.base < snap.frames[k - 1].base) return fail(`${where}: its stack base ${fr.base} is ${k === 0 ? 'not 0' : "below its caller's"}`);
    if (fr.base > snap.stack.length) return fail(`${where}: its stack base ${fr.base} is above the top of the stack`);
    // the blocks that enclose pc, outermost first: they must be exactly the frame's labels
    const enclosing = []; f.code.forEach((ins, i) => { if (['block', 'loop', 'if'].includes(ins.op) && i < fr.pc && fr.pc <= ins.endAt) enclosing.push(i); });
    if (enclosing.length !== fr.labels.length) return fail(`${where}: ${fr.labels.length} open blocks, but ${enclosing.length} enclose pc ${fr.pc}`);
    for (let j = 0; j < enclosing.length; j++) {
      const l = fr.labels[j], b = f.code[enclosing[j]];
      if (l.pc !== enclosing[j]) return fail(`${where}: open block ${j} is at pc ${l.pc}, but the block that encloses pc ${fr.pc} starts at ${enclosing[j]}`);
      if (l.arity !== (b.op === 'loop' ? 0 : b.result.length)) return fail(`${where}: open block ${j} has the wrong arity`);
      const entry = after.get(`${fi}:${enclosing[j]}`);          // the height just inside the block (an if has popped its condition)
      if (l.height !== fr.base + entry) return fail(`${where}: open block ${j} has stack height ${l.height - fr.base}, validation says ${entry}`);
    }
    // the frame's part of the value stack
    const end = top ? snap.stack.length : snap.frames[k + 1].base, have = end - fr.base;
    let want = heightBefore(fi, fr.pc);
    if (!top || snap.status === 'suspended') {
      const call = f.code[fr.pc - 1];
      if (!call || call.op !== 'call') return fail(`${where}: a caller must stop just after a call`);
      if (!top && call.imm !== snap.frames[k + 1].func) return fail(`${where}: the call at pc ${fr.pc - 1} is to ${mod.funcName(call.imm)}, but the next frame runs ${mod.funcName(snap.frames[k + 1].func)}`);
      if (top && call.imm >= mod.imports.length) return fail(`${where}: suspended in a call that is not an import`);
      want -= mod.typeOfFunc(call.imm).results.length;
      if (top && snap.pending && snap.pending.arity !== mod.typeOfFunc(call.imm).results.length) return fail(`${where}: the pending call returns ${mod.typeOfFunc(call.imm).results.length} values, not ${snap.pending.arity}`);
    }
    if (want === undefined || have !== want) return fail(`${where}: ${have} values on its stack, validation says ${want}`);
  }
  return { ok: true };
}

/* ---------- the link ---------- */
class Link {
  constructor({ latency = 500, perByte = 1 } = {}) { Object.assign(this, { latency, perByte }); this.clock = 0; this.log = []; this.counters = { messages: 0, bytes: 0, roundTrips: 0 }; }
  send(from, to, type, bytes, info = {}) { const t0 = this.clock; this.clock += this.latency + this.perByte * bytes; this.counters.messages++; this.counters.bytes += bytes; const e = { kind: 'msg', from, to, type, bytes, t0, t1: this.clock, ...info }; this.log.push(e); return e; }
  // a round trip: a request of m bytes and a reply of r bytes
  call(from, to, type, m, r, info) { this.counters.roundTrips++; this.send(from, to, type, m, info); this.send(to, from, type + ' reply', r, info); }
  note(e) { e.t = this.clock; this.log.push(e); return e; }
}

/* ---------- a node and its kernel ---------- */
class Node {
  constructor(w, name, files = {}) { this.w = w; this.name = name; this.files = new Map(Object.entries(files).map(([p, s]) => [p, Array.from(enc(s))])); this.out = []; this.store = new Map(); }
  text() { return String.fromCharCode(...this.out); }
  // the system calls of a process on this node: copy-in and copy-out here, the resource wherever its handle says
  imports(p) {
    const w = this.w, mem = () => p.memory();
    const fits = (ptr, n) => ptr >= 0 && n >= 0 && ptr + n <= mem().length;
    const console = (h, f) => { if (h.node === this.name) return f(w.nodes[h.node]); w.link.call(this.name, h.node, 'CONSOLE', 16, 13, { pid: p.pid }); return f(w.nodes[h.node]); };
    return { os: {
      putc: (c) => { const h = p.handles[1]; if (h) console(h, (n) => n.out.push(c & 255)); w.link.note({ kind: 'sys', pid: p.pid, node: this.name, name: 'putc', args: [c] }); },
      getc: () => -1,
      open: (ptr, n) => {
        if (!fits(ptr, n)) return ERR.EFAULT;
        const path = dec(mem().slice(ptr, ptr + n)), at = w.where(path, this.name);
        if (!at) return ERR.ENOENT;
        if (at !== this.name) w.link.call(this.name, at, 'OPEN', 15 + n, 13, { pid: p.pid });
        let fd = 3; while (p.handles[fd]) fd++;
        p.handles[fd] = { kind: 'file', node: at, path, pos: 0, hash: sha256(Uint8Array.from(w.nodes[at].files.get(path))) };
        w.link.note({ kind: 'sys', pid: p.pid, node: this.name, name: 'open', args: [path], result: fd });
        return fd;
      },
      read: (fd, ptr, n) => {
        const h = p.handles[fd]; if (!h || h.kind !== 'file') return ERR.EBADF; if (!fits(ptr, n)) return ERR.EFAULT;
        const data = w.nodes[h.node].files.get(h.path).slice(h.pos, h.pos + Math.max(0, n));
        if (h.node !== this.name) w.link.call(this.name, h.node, 'READ', 23, 13 + data.length, { pid: p.pid });
        mem().set(data, ptr); h.pos += data.length;
        w.link.note({ kind: 'sys', pid: p.pid, node: this.name, name: 'read', args: [fd, n], result: data.length, remote: h.node !== this.name });
        return data.length;
      },
      write: (fd, ptr, n) => { const h = p.handles[fd]; if (!h) return ERR.EBADF; if (!fits(ptr, n)) return ERR.EFAULT; const d = mem().slice(ptr, ptr + n); if (h.kind === 'console') { console(h, (nd) => nd.out.push(...d)); return n; } return ERR.EBADF; },
      close: (fd) => { const h = p.handles[fd]; if (!h) return ERR.EBADF; if (h.kind === 'file' && h.node !== this.name) w.link.call(this.name, h.node, 'CLOSE', 19, 13, { pid: p.pid }); p.handles[fd] = null; return 0; },
    } };
  }
  // load a program as a process here, on the teaching machine or on the host's engine
  spawn(src, { engine = 'machine' } = {}) {
    const code = typeof src === 'string' ? wat(src) : src, mod = decode(code);
    const v = validate(mod); if (!v.ok) throw new Error(`rejected: ${v.error}`);
    const con = { kind: 'console', node: this.name };
    const p = { pid: this.w.procs.length + 1, node: this.name, home: this.name, code, mod, engine, handles: [con, { ...con }, { ...con }], ticks: 0 };
    this.w.procs.push(p); learn(this, splitModule(code));          // a node has the code of what it runs
    this.attach(p);
    if (mod.exports.some((e) => e.name === '_start')) { if (engine !== 'machine') throw new Error('the host engine runs only tick programs here'); p.machine.call('_start'); }
    this.w.link.note({ kind: 'spawn', pid: p.pid, node: this.name, engine });
    return p;
  }
  // give a process an engine on this node, with this node's system calls
  attach(p, snap) {
    p.node = this.name;
    if (p.engine === 'machine') {
      p.machine = snap ? Machine.restore(p.mod, this.imports(p), snap, { fuel: 1e8 }) : new Machine(p.mod, this.imports(p), { fuel: 1e8 });
      p.memory = () => p.machine.memory;
    } else {
      const inst = new WebAssembly.Instance(new WebAssembly.Module(p.code), this.imports(p));
      p.instance = inst; p.memory = () => new Uint8Array(inst.exports.memory.buffer);
      if (snap) { p.memory().set(snap.memory); globalExports(p.mod).forEach((name, i) => { inst.exports[name].value = snap.globals[i]; }); }
    }
  }
}
// the export name of every global, in index order; a global the host cannot see makes a native process immovable
function globalExports(mod) {
  return mod.globals.map((g, i) => { const e = mod.exports.find((x) => x.kind === 'global' && x.index === i); if (!e) throw new Error(`global ${i} is not exported: the host engine cannot show it`); return e.name; });
}

/* ---------- the world: two nodes, a link, migration ---------- */
const LOG16 = Array.from({ length: 12 }, (_, i) => `job ${String(i + 1).padStart(2, '0')} done on ${i % 3 ? 'beta' : 'alpha'}`).join('\n') + '\n';
function world({ latency = 500, perByte = 1, replicas = [], warm = [] } = {}) {
  const w = { link: new Link({ latency, perByte }), procs: [] };
  w.nodes = { alpha: new Node(w, 'alpha', { '/home/ada/log.txt': LOG16 }), beta: new Node(w, 'beta') };
  for (const path of replicas) w.nodes.beta.files.set(path, w.nodes.alpha.files.get(path).slice());
  Object.assign(w, { alpha: w.nodes.alpha, beta: w.nodes.beta });
  // which node a process on `from` reaches a path on: its own if it has the file, else the one that does
  w.where = (path, from) => (w.nodes[from].files.has(path) ? from : Object.keys(w.nodes).find((n) => w.nodes[n].files.has(path)));
  for (const src of warm) learn(w.beta, splitModule(typeof src === 'string' ? wat(src) : src));
  w.runTo = (p, step) => { while (p.machine.running && p.machine.counters.steps < step) p.machine.step(); return p; };
  w.finish = (p) => { if (p.machine) while (p.machine.running) p.machine.step(); return p; };
  w.tick = (p) => { p.ticks++; if (p.engine === 'machine') { p.machine.call('tick'); while (p.machine.running) p.machine.step(); return p.machine.result; } return p.instance.exports.tick(); };
  w.migrate = (p, to, opts) => migrate(w, p, to, opts);
  return w;
}
function learn(node, split) { node.store.set(split.skeletonHash, split.skeleton); for (const f of split.funcs) node.store.set(f.hash, f.body); }

// a snapshot of a process: any instruction boundary on the teaching machine; only between ticks on the host engine
function capture(p) {
  if (p.engine === 'machine') { const s = p.machine.snapshot(); if (s.status === 'done') { s.stack = []; s.result = undefined; } return s; }
  const names = globalExports(p.mod);
  return { memory: Array.from(p.memory()), globals: names.map((n) => p.instance.exports[n].value | 0), stack: [], frames: [], status: 'done', result: undefined, counters: { steps: 0, crossings: 0 }, pending: null };
}

// Move a process. Steps, as in the walkthrough: capture; offer the code's hashes; receive the list of missing ones;
// send the missing code, the state and the handles; on the target, check the code's hashes, validate the module and
// the state, rebind the handles, and resume. ask: false sends all the code without asking. tamper(state) lets a check
// corrupt the state in transit, to see the validator refuse it; validate: false restores it anyway.
function migrate(w, p, to, { ask = true, memory = 'changed', engine = p.engine, forge, tamper, tamperCode, validate: check = true, console: con = 'home' } = {}) {
  const link = w.link, from = p.node, src = w.nodes[from], dst = w.nodes[to], split = splitModule(p.code);
  const t0 = link.clock, m0 = { ...link.counters };
  const snap = capture(p);
  if (engine !== 'machine' && snap.frames.length) return { ok: false, error: 'the host engine cannot resume a process in the middle of a call; move it between ticks' };
  const hashes = [split.skeletonHash, ...split.funcs.map((f) => f.hash)];
  const hashOf = (fi) => (split.funcs.find((f) => f.index === fi) || { hash: '0'.repeat(64) }).hash;   // a forged frame may name no function
  let sendSnap = snap; if (forge) { const copy = JSON.parse(JSON.stringify(snap)); sendSnap = forge(copy, { split, mod: split.mod }) || copy; }
  const st = encodeState(sendSnap, split.mod, hashOf, { memory });
  // the handle table: kind, path and position; 1 + path + 8 bytes each
  const handles = p.handles.map((h) => (h ? { ...h } : null)), handleBytes = 4 + handles.reduce((a, h) => a + (!h ? 1 : h.kind === 'console' ? 2 : 2 + h.path.length + 4 + 32), 0);
  const parts = { manifest: 0, want: 0, code: 0, state: st.bytes.length, handles: handleBytes };
  link.note({ kind: 'capture', pid: p.pid, node: from, step: snap.counters.steps, sizes: st.sizes });
  let missing;
  if (ask) {
    parts.manifest = 1 + 32 * hashes.length; link.send(from, to, 'MANIFEST', parts.manifest, { pid: p.pid, hashes: hashes.length });
    missing = hashes.filter((h) => !dst.store.has(h));
    parts.want = 1 + 32 * missing.length; link.send(to, from, 'WANT', parts.want, { pid: p.pid, missing: missing.length });
    link.counters.roundTrips++;
  } else missing = hashes;
  const sent = missing.map((h) => ({ hash: h, bytes: h === split.skeletonHash ? split.skeleton : split.funcs.find((f) => f.hash === h).body }));
  if (tamperCode) tamperCode(sent);
  parts.code = sent.reduce((a, d) => a + 36 + d.bytes.length, 0) + (ask ? 0 : 32 * hashes.length);
  let stateBytes = st.bytes; if (tamper) stateBytes = tamper(stateBytes, { snap, split, hashOf }) || stateBytes;
  link.send(from, to, 'IMAGE', 1 + parts.code + stateBytes.length + parts.handles, { pid: p.pid });
  link.counters.roundTrips++;
  // on the target: the code
  const refuse = (error) => { link.send(to, from, 'REFUSED', 5, { pid: p.pid }); link.note({ kind: 'refuse', pid: p.pid, node: to, error }); return { ok: false, error, parts, time: link.clock - t0 }; };
  for (const d of sent) { const got = d.hash === split.skeletonHash ? sha256(d.bytes) : sha256(concat([enc(typeKey(split.funcs.find((f) => f.hash === d.hash).type) + '|'), d.bytes])); if (got !== d.hash) return refuse(`code ${short(d.hash)} hashes to ${short(got)}`); }
  for (const d of sent) dst.store.set(d.hash, d.bytes);
  const code = assemble(dst.store.get(split.skeletonHash), split.funcs.map((f) => dst.store.get(f.hash)));
  let mod; try { mod = decode(code); } catch (e) { return refuse(`the code does not decode: ${e.message}`); }
  // the state
  const indexOf = (h) => { const i = split.funcs.findIndex((f) => f.hash === h); return i < 0 ? undefined : mod.imports.length + i; };
  let got; try { got = decodeState(stateBytes, mod, indexOf); } catch (e) { return refuse(`the state is malformed: ${e.message}`); }
  if (check) { const v = validateState(got, mod); link.note({ kind: 'validate', pid: p.pid, node: to, ok: v.ok, error: v.error }); if (!v.ok) return refuse(v.error); }
  // the handles: a file the target stores is reopened there at the same position; any other resource stays where
  // it is and is reached through the link; the console stays at home unless asked otherwise
  const rebound = handles.map((h, fd) => {
    if (!h) return null;
    let after;
    if (h.kind === 'console') after = { ...h, node: con === 'local' ? to : h.node };
    else after = { ...h, node: dst.files.has(h.path) && sha256(Uint8Array.from(dst.files.get(h.path))) === h.hash ? to : h.node };
    return { fd, before: h, after, how: after.node === to ? 'local' : 'proxy' };
  });
  link.send(to, from, 'ACK', 5, { pid: p.pid });
  // resume
  const q = { ...p, pid: p.pid, code, mod, engine, handles: rebound.map((r) => (r ? r.after : null)) };
  w.procs[p.pid - 1] = q; p.moved = true;
  dst.attach(q, got);
  link.note({ kind: 'resume', pid: q.pid, node: to, step: got.counters.steps, engine });
  return { ok: true, proc: q, parts, rebound, missing: missing.length, hashes: hashes.length, stateSizes: st.sizes, time: link.clock - t0, messages: link.counters.messages - m0.messages, roundTrips: link.counters.roundTrips - m0.roundTrips, bytes: link.counters.bytes - m0.bytes };
}

module.exports = { world, migrate, capture, splitModule, assemble, sha256, encodeState, decodeState, validateState, initialMemory, globalExports, ERR, LOG16 };
