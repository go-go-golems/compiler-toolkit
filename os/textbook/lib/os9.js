// lib/os9.js — OS-9 "Courier" (Chapter 17): processes and channel ends as values that move between two kernels.
//
// Two nodes, alpha and beta, run processes on the teaching machine. Processes share nothing and talk only over
// synchronous channels (a send waits until a receive takes it, as in CSP). A channel has two ends, an output end
// (!) and an input end (?), held in per-process handle tables. An end can itself be sent over a channel (as in the
// π-calculus); with ends: 'linear' (the default) the sender loses it at once (occam-π's send-and-lose), so every end
// has exactly one holder, and a channel's state lives on the node of its one input end and moves with it. With
// ends: 'alias' an end is copied when sent, so it can have several holders, and the kernel must keep each channel's
// state on the node that created it. A whole process can move with os.go(node): its machine is frozen, encoded as
// an image and sent; the ends it holds go with it. The link between the nodes is Chapter 16's: a message of m bytes
// arrives L + b·m microseconds after it is sent. Time is simulated by events; a guest's own steps take no time.
//
//   const { Courier } = require('book:lib/os9');
//   const os = new Courier({ latency: 500, ends: 'linear' });
//   const c = os.channel('alpha');                         // { out, in }: two end ids, created on alpha
//   os.spawn('alpha', src1, { ends: [c.out] }); os.spawn('beta', src2, { ends: [c.in] });
//   os.run();  os.counters; os.log; os.owners()
//
// System calls (module "os"): chan(ptr) writes the two new handles at ptr and ptr + 4; send(h, v) and recv(h) move
// an i32; give(h, e) sends the end held at handle e and take(h) receives one, returning its new handle; close(h);
// putc(c); go(n) moves the caller to node n (0 alpha, 1 beta) and returns n; here() returns the node it runs on.
const { decode, validate, Machine } = require('book:lib/machine');
const { wat } = require('book:lib/wat');

const ERR = { EBADF: -9, EINVAL: -22 };
const NODES = ['alpha', 'beta'];
// message sizes in bytes: a kind byte, a 4-byte channel id, then the payload
// (VAL: the value, 4; ACK: none; END: the end's id, 4, its direction and the node of its channel's state, 1 each;
// WHERE: the node, 1; REQ: the asking node, 1). A MOVE is a kind byte, the image, and OFFER bytes per queued offer.
const SIZE = { VAL: 9, ACK: 5, WHERE: 6, REQ: 6, END: 11, OFFER: 9 };

class Courier {
  constructor({ latency = 500, perByte = 1, ends = 'linear', quantum = 50, memory = 'changed', fuel = 10000000 } = {}) {
    Object.assign(this, { latency, perByte, mode: ends, quantum, memoryMode: memory, fuel });
    this.clock = 0; this.seq = 0; this.queue = []; this.ready = []; this.log = [];
    this.nodes = Object.fromEntries(NODES.map((n) => [n, { name: n, out: [], down: false, where: new Map() }]));
    this.chans = []; this.ends = []; this.procs = [];
    this.counters = { messages: 0, bytes: 0, forwards: 0, moves: 0, moveBytes: 0 };
    this.hooks = {};
  }
  /* ---------- time and the link ---------- */
  at(t, fn) { this.queue.push({ t, k: this.seq++, fn }); }
  send(from, to, type, bytes, info, onArrive) {
    const t0 = this.clock, t1 = t0 + this.latency + this.perByte * bytes;
    this.counters.messages++; this.counters.bytes += bytes;
    const e = { kind: 'msg', type, from, to, t0, t1, bytes, ...info };
    this.log.push(e);
    this.at(t1, () => { if (this.nodes[to].down) { e.lost = true; return; } onArrive(); });
  }
  note(e) { e.t = this.clock; this.log.push(e); return e; }
  /* ---------- channels and ends ---------- */
  channel(home) {
    const c = { id: this.chans.length, home, loc: home, offers: [], readers: [] };
    this.chans.push(c); this.nodes[home].where.set(c.id, home);
    const out = { id: this.ends.length, chan: c.id, dir: 'out', holders: [] }; this.ends.push(out);
    const inp = { id: this.ends.length, chan: c.id, dir: 'in', holders: [] }; this.ends.push(inp);
    c.out = out.id; c.in = inp.id;
    return { out: out.id, in: inp.id, chan: c.id };
  }
  install(p, endId) {
    const e = this.ends[endId]; let h = 0; while (p.handles[h] !== undefined && p.handles[h] !== null) h++;
    p.handles[h] = endId; e.holders.push(p.pid);
    this.nodes[p.node].where.set(e.chan, e.dir === 'in' && this.mode === 'linear' ? p.node : this.nodes[p.node].where.get(e.chan) ?? this.chans[e.chan].loc);
    return h;
  }
  release(p, h) { const id = p.handles[h], e = this.ends[id]; p.handles[h] = null; e.holders.splice(e.holders.indexOf(p.pid), 1); return id; }
  // every end, with the processes that hold it and whether it is in flight (inside an offer or a message)
  owners() {
    const inFlight = new Set(); for (const c of this.chans) for (const o of c.offers) if (o.kind === 'end') inFlight.add(o.end);
    for (const id of this.flying || []) inFlight.add(id);
    return this.ends.map((e) => ({ id: e.id, chan: e.chan, dir: e.dir, holders: e.holders.slice(), flying: inFlight.has(e.id) }));
  }
  /* ---------- processes ---------- */
  spawn(node, src, { ends = [], name } = {}) {
    const code = typeof src === 'string' ? wat(src) : src, mod = decode(code), v = validate(mod);
    if (!v.ok) throw new Error(`rejected: ${v.error}`);
    const p = { pid: this.procs.length + 1, name: name || `p${this.procs.length + 1}`, node, code, mod, handles: [], status: 'ready', out: [] };
    this.procs.push(p);
    for (const id of ends) this.install(p, id);
    p.machine = new Machine(mod, this.imports(p), { fuel: this.fuel });
    p.machine.call('_start');
    this.ready.push(p);
    this.note({ kind: 'spawn', pid: p.pid, name: p.name, node });
    return p;
  }
  // a blocked process becomes ready with the result of its call; deferred to an event at the same time, so that a
  // call answered while the caller is still inside it (a local rendezvous) has suspended first
  wake(p, value) { this.at(this.clock, () => { p.machine.resume(value); p.status = 'ready'; this.ready.push(p); this.note({ kind: 'wake', pid: p.pid, node: p.node, value }); }); }
  run({ maxEvents = 1e6 } = {}) {
    if (!this.started) this.settle();
    let n = 0;
    for (;;) {
      if (++n > maxEvents) throw new Error('os9: too many events');
      if (this.ready.length) { this.slice(this.ready.shift()); continue; }
      if (!this.queue.length) break;
      let i = 0; for (let j = 1; j < this.queue.length; j++) if (this.queue[j].t < this.queue[i].t || (this.queue[j].t === this.queue[i].t && this.queue[j].k < this.queue[i].k)) i = j;
      const ev = this.queue.splice(i, 1)[0]; this.clock = Math.max(this.clock, ev.t); ev.fn();
    }
    for (const p of this.procs) if (p.status === 'blocked') p.status = 'blocked forever';
    return this;
  }
  slice(p) {
    if (this.nodes[p.node].down) { p.status = 'lost'; return; }
    const m = p.machine;
    for (let i = 0; i < this.quantum && m.running; i++) { m.step(); if (p.moveTo) break; }
    if (p.moveTo) { const to = p.moveTo; p.moveTo = null; this.move(p, to); return; }
    if (m.running) this.ready.push(p);
    else if (m.status === 'suspended') p.status = 'blocked';
    else { p.status = m.status; this.note({ kind: 'end', pid: p.pid, node: p.node, status: m.status }); }
  }
  /* ---------- the system calls ---------- */
  imports(p) {
    const k = this, S = Machine.SUSPEND;
    const end = (h, dir) => { const id = p.handles[h]; if (id === undefined || id === null) return ERR.EBADF; const e = k.ends[id]; return e.dir === dir ? e : ERR.EINVAL; };
    const sys = (name, args, result) => { k.note({ kind: 'sys', pid: p.pid, node: p.node, name, args, result: result === S ? 'waits' : result, step: p.machine.counters.steps }); return result; };
    return { os: {
      putc: (c) => { k.nodes[p.node].out.push(c & 255); p.out.push(c & 255); sys('putc', [c]); },
      here: () => sys('here', [], NODES.indexOf(p.node)),
      chan: (ptr) => {
        if (ptr < 0 || ptr + 8 > p.machine.memory.length) return sys('chan', [ptr], -14);
        const c = k.channel(p.node), a = k.install(p, c.out), b = k.install(p, c.in), v = p.machine.view();
        v.setInt32(ptr, a, true); v.setInt32(ptr + 4, b, true); return sys('chan', [ptr], 0);
      },
      send: (h, v) => { const e = end(h, 'out'); if (typeof e === 'number') return sys('send', [h, v], e); k.offer(p, e, { kind: 'val', value: v | 0 }); return sys('send', [h, v], S); },
      give: (h, eh) => {
        const e = end(h, 'out'); if (typeof e === 'number') return sys('give', [h, eh], e);
        const id = p.handles[eh]; if (id === undefined || id === null) return sys('give', [h, eh], ERR.EBADF);
        if (id === e.id) return sys('give', [h, eh], ERR.EINVAL);
        if (k.mode === 'linear') k.release(p, eh);          // send-and-lose: the sender no longer has it
        k.offer(p, e, { kind: 'end', end: id }); return sys('give', [h, eh], S);
      },
      recv: (h) => { const e = end(h, 'in'); if (typeof e === 'number') return sys('recv', [h], e); return sys('recv', [h], k.receive(p, e, 'val')); },
      take: (h) => { const e = end(h, 'in'); if (typeof e === 'number') return sys('take', [h], e); return sys('take', [h], k.receive(p, e, 'end')); },
      close: (h) => { const id = p.handles[h]; if (id === undefined || id === null) return sys('close', [h], ERR.EBADF); k.release(p, h); return sys('close', [h], 0); },
      go: (n) => { if (n < 0 || n >= NODES.length) return sys('go', [n], ERR.EINVAL); if (NODES[n] === p.node) return sys('go', [n], n); p.moveTo = NODES[n]; return sys('go', [n], S); },
    } };
  }
  /* ---------- channel protocol ---------- */
  // a sender's offer goes to the node where the channel's state lives, as this node believes it to be
  offer(p, e, o) {
    const c = this.chans[e.chan], from = p.node;
    Object.assign(o, { from: p.pid, fromNode: from, chan: c.id });
    if (o.kind === 'end') (this.flying = this.flying || new Set()).add(o.end);
    p.status = 'blocked';
    const dest = this.mode === 'alias' ? c.home : (this.nodes[from].where.get(c.id) ?? c.loc);
    if (dest === from) this.arrive(c, o, from);
    else this.send(from, dest, o.kind === 'end' ? 'END' : 'VAL', o.kind === 'end' ? SIZE.END : SIZE.VAL, { chan: c.id, value: o.value, end: o.end }, () => this.arrive(c, o, dest));
  }
  // an offer reaches a node: if the channel's state is elsewhere, forward it; else match it with a reader or queue it
  arrive(c, o, node) {
    if (node !== c.loc) {
      const next = this.nodes[node].where.get(c.id) ?? c.loc;
      this.counters.forwards++;
      this.send(node, next, o.kind === 'end' ? 'END' : 'VAL', o.kind === 'end' ? SIZE.END : SIZE.VAL, { chan: c.id, value: o.value, end: o.end, forward: true }, () => this.arrive(c, o, next));
      return;
    }
    const i = c.readers.findIndex((r) => r.want === o.kind);
    if (i >= 0) { const r = c.readers.splice(i, 1)[0]; this.deliver(c, o, r); }
    else c.offers.push(o);
  }
  // a process asks to receive: in linear mode the channel's state is on its own node; in alias mode it may not be
  receive(p, e, want) {
    const c = this.chans[e.chan];
    if (c.loc === p.node) {
      const i = c.offers.findIndex((o) => o.kind === want);
      if (i < 0) { c.readers.push({ pid: p.pid, node: p.node, want }); p.status = 'blocked'; return Machine.SUSPEND; }
      const o = c.offers.splice(i, 1)[0];
      return this.complete(c, o, p);
    }
    // alias mode: ask the channel's home node, and wait for its answer
    p.status = 'blocked';
    this.send(p.node, c.loc, 'REQ', SIZE.REQ, { chan: c.id }, () => {
      const i = c.offers.findIndex((o) => o.kind === want), r = { pid: p.pid, node: p.node, want };
      if (i >= 0) this.deliver(c, c.offers.splice(i, 1)[0], r); else c.readers.push(r);
    });
    return Machine.SUSPEND;
  }
  // a matched offer and reader: the value or end goes to the reader's node, and the sender is acknowledged
  deliver(c, o, r) {
    const p = this.procs[r.pid - 1];
    if (r.node === c.loc) { const v = this.complete(c, o, p); this.wake(p, v); return; }
    this.send(c.loc, r.node, o.kind === 'end' ? 'END' : 'VAL', o.kind === 'end' ? SIZE.END : SIZE.VAL, { chan: c.id, value: o.value, end: o.end, reply: true }, () => { const v = this.complete(c, o, p, true); this.wake(p, v); });
    this.ack(c, o);
  }
  // the reader receives: a value is returned; an end is installed in its handle table (and, if it is an input
  // end in linear mode, its channel's state moves to the reader's node and the output end's node is told)
  complete(c, o, p, acked) {
    if (!acked) this.ack(c, o);
    if (o.kind === 'val') return o.value;
    this.flying.delete(o.end);
    const h = this.install(p, o.end), e = this.ends[o.end];
    if (e.dir === 'in' && this.mode === 'linear') this.relocate(this.chans[e.chan], p.node, p.node);
    else if (e.dir === 'out') this.nodes[p.node].where.set(e.chan, this.mode === 'alias' ? this.chans[e.chan].home : this.chans[e.chan].loc);
    return h;
  }
  ack(c, o) {
    const s = this.procs[o.from - 1];
    if (s.node === c.loc) { this.wake(s, 0); return; }
    this.send(c.loc, s.node, 'ACK', SIZE.ACK, { chan: c.id }, () => this.wake(s, 0));
  }
  // linear mode: a channel's state follows its input end; the old node keeps a forwarding entry, and the node of
  // the one output end is told where the state now is
  relocate(c, to, notifier = to) {
    const from = c.loc; if (from === to) return;
    c.loc = to; this.nodes[from].where.set(c.id, to); this.nodes[to].where.set(c.id, to);
    this.note({ kind: 'relocate', chan: c.id, from, to });
    const out = this.ends[c.out], holder = out.holders.length ? this.procs[out.holders[0] - 1] : null;
    if (holder && holder.node !== notifier && holder.status !== 'moving') this.send(notifier, holder.node, 'WHERE', SIZE.WHERE, { chan: c.id, node: to }, () => this.nodes[holder.node].where.set(c.id, to));
    else if (holder) this.nodes[holder.node].where.set(c.id, to);
  }
  // before the first event: each channel's state is where its input end is (linear) or where it was made (alias)
  settle() {
    this.started = true;
    for (const c of this.chans) {
      const r = this.ends[c.in].holders[0];
      c.loc = this.mode === 'linear' && r ? this.procs[r - 1].node : c.home;
      for (const n of NODES) this.nodes[n].where.set(c.id, c.loc);
    }
  }
  /* ---------- moving a whole process ---------- */
  move(p, to) {
    const from = p.node, snap = p.machine.snapshot(), img = encodeImage(p, snap, this.memoryMode);
    p.status = 'moving'; this.counters.moves++; this.counters.moveBytes += img.bytes;
    this.note({ kind: 'move', pid: p.pid, from, to, bytes: img.bytes, sizes: img.sizes, step: snap.counters.steps });
    const ins = p.handles.filter((id) => id !== null && id !== undefined && this.ends[id].dir === 'in').map((id) => this.ends[id].chan);
    // in linear mode, the input ends it holds take their channels' state along (queued offers travel in the image)
    let carried = 0; if (this.mode === 'linear') for (const ch of ins) carried += this.chans[ch].offers.length * SIZE.OFFER;
    if (this.mode === 'linear') for (const ch of ins) this.relocate(this.chans[ch], to, from);
    this.send(from, to, 'MOVE', 1 + img.bytes + carried, { pid: p.pid }, () => {
      p.node = to;
      p.machine = Machine.restore(p.mod, this.imports(p), snap, { fuel: this.fuel });
      for (const id of p.handles) if (id !== null && id !== undefined && this.ends[id].dir === 'out') this.nodes[to].where.set(this.ends[id].chan, this.mode === 'alias' ? this.chans[this.ends[id].chan].home : this.chans[this.ends[id].chan].loc);
      this.note({ kind: 'arrive', pid: p.pid, node: to });
      this.wake(p, NODES.indexOf(to));
      if (this.hooks.arrive) this.hooks.arrive(p, from);
    });
  }
  crash(node) { this.nodes[node].down = true; this.note({ kind: 'crash', node }); }
  text(node) { return String.fromCharCode(...this.nodes[node].out); }
}

// The image of a process: header, code, the bytes of memory that differ from the code's initial memory (or all of
// it), registers (stack, frames, globals, counters, the suspended call) and the handle table. Sizes in bytes.
function encodeImage(p, snap, mode = 'changed') {
  const base = new Uint8Array(p.mod.memory ? p.mod.memory.min * 65536 : 0); for (const d of p.mod.datas) base.set(d.bytes, d.offset);
  let mem = 4;
  if (mode === 'all') mem += snap.memory.length;
  else { mem += 4; for (let i = 0; i < snap.memory.length;) { if (snap.memory[i] === base[i]) { i++; continue; } let j = i; while (j < snap.memory.length && snap.memory[j] !== base[j]) j++; mem += 8 + (j - i); i = j; } }
  let reg = 4 * (3 + snap.globals.length + snap.stack.length + 1) + 8;
  for (const f of snap.frames) reg += 4 * (5 + f.locals.length + 1 + 3 * f.labels.length);
  const sizes = { header: 12, code: 4 + p.code.length, memory: mem, registers: reg, handles: 4 + 4 * p.handles.length };
  return { sizes, bytes: Object.values(sizes).reduce((a, b) => a + b, 0) };
}

module.exports = { Courier, encodeImage, ERR, NODES, SIZE };
