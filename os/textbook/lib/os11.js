// lib/os11.js — OS-11 "Amber": every process survives a restart without doing anything to save itself.
// Chapter 20 builds it. A World is one or more nodes, each a kernel with processes on the teaching machine, a disk (a
// Store) and channels to other processes, local or across a link. The kernel checkpoints everything it runs into its
// store: each process's machine state, the blocks of linear memory that changed, the channels, and the scheduler. A
// crash loses everything but the stores and the screen; restart() rebuilds the world from the last checkpoint that
// committed, and running on gives the same result as if nothing had happened.
//
//   const { World, preinit } = require('book:lib/os11');
//   const w = new World({ quantum: 50, output: 'commit' });
//   const a = w.node('A');
//   a.spawn('count', wat(P.count));
//   w.every(5, 'A');                 // checkpoint node A every 5 ticks
//   w.run({ until: 23 }); const back = World.restart(w, { downtime: 4 }); back.run();
//   back.screen.join('')
//
// Self-contained (STYLE §10): it uses only lib/machine.js.
'use strict';
const { decode, validate, Machine, Trap } = require('book:lib/machine');

const BLOCK = 1024;            // the unit in which a checkpoint compares and writes linear memory, in bytes
const EPIPE = -32;
const HEX = [...Array(256).keys()].map((b) => b.toString(16).padStart(2, '0'));
const hex = (u8) => { let s = ''; for (const b of u8) s += HEX[b]; return s; };           // no Buffer: this runs in the page
const unhex = (s) => { const u = new Uint8Array(s.length / 2); for (let i = 0; i < u.length; i++) u[i] = parseInt(s.substr(2 * i, 2), 16); return u; };
function hash(u8) { let h = 0x811c9dc5; for (const b of u8) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, '0'); }

/* ---------- the store: a disk that survives a crash; a checkpoint counts only once its commit record is written ---------- */
class Store {
  constructor() { this.log = []; this.recs = []; this.bytes = 0; this.copied = 0; this.codes = new Set(); }
  // a record is written as text (its size is what the disk holds) and read back from that text
  write(rec) { const s = JSON.stringify(rec); this.log.push(s); this.recs.push(JSON.parse(s)); this.bytes += s.length; if (rec.type === 'block') this.copied += BLOCK; }
  records() { return this.recs; }
  commits() { return this.recs.filter((r) => r.type === 'commit').map((r) => r.epoch); }
  // the bytes a restart at epoch e reads: the code, that epoch's process and kernel records, the newest block of
  // every index. A migration of the same state would send exactly these.
  image(e) {
    let n = 0; const newest = new Map();
    this.recs.forEach((r, i) => {
      if (r.type === 'code' || (r.epoch === e && (r.type === 'proc' || r.type === 'kernel' || r.type === 'channels'))) n += this.log[i].length;
      if (r.type === 'block' && r.epoch <= e) newest.set(`${r.proc}#${r.i}`, this.log[i].length);
    });
    for (const v of newest.values()) n += v;
    return { bytes: n, blocks: newest.size };
  }
  // a crash in the middle of writing: the disk keeps only the first n records
  tear(n) { this.log.length = n; this.recs.length = n; return this; }
  // everything a restart needs from epoch e: each record of that epoch, and memory rebuilt from the newest block
  // of every index written at or before e (unchanged blocks are not written again: they stay where they were)
  epoch(e) {
    const R = this.records(), out = { procs: {}, kernel: null, code: {}, memory: {} };
    for (const r of R) {
      if (r.type === 'code') out.code[r.hash] = r.hex;
      else if (r.epoch === e && r.type === 'proc') out.procs[r.name] = r;
      else if (r.epoch === e && r.type === 'kernel') out.kernel = r;
    }
    for (const r of R) if (r.type === 'block' && r.epoch <= e && out.procs[r.proc]) {
      const m = (out.memory[r.proc] ||= new Uint8Array(out.procs[r.proc].memLen));
      m.set(unhex(r.hex), r.i * BLOCK);
    }
    return out;
  }
}

/* ---------- a world of nodes, channels between processes, and a clock ---------- */
class World {
  constructor({ quantum = 50, output = 'direct', incremental = true } = {}) {
    this.quantum = quantum; this.output = output; this.incremental = incremental;
    this.tick = 0; this.wall = 0; this.nodes = {}; this.channels = []; this.flight = []; this.seq = 0;
    this.screen = []; this.screenAt = []; this.pending = []; this.schedule = []; this.snapshots = {}; this.log = []; this.trace = [];
  }
  node(name) { return (this.nodes[name] = new Node(this, name)); }
  // a channel from process `from` to process `to` (each named node/name); latency in ticks, at least 1
  // (handles: the sender's and the receiver's handle numbers for it; by default the next free ones)
  channel(from, to, latency = 1, { out, in: inn } = {}) {
    const ch = { id: this.channels.length, from, to, latency, queue: [] };
    this.channels.push(ch);
    const [fn, fp] = from.split('/'), [tn, tp] = to.split('/');
    const put = (p, h, d) => { if (h === undefined) p.handles.push(d); else p.handles[h] = d; };
    put(this.nodes[fn].proc(fp), out, { kind: 'out', ch: ch.id });
    put(this.nodes[tn].proc(tp), inn, { kind: 'in', ch: ch.id });
    return ch;
  }
  cross(ch) { return ch.from.split('/')[0] !== ch.to.split('/')[0]; }
  send(ch, v, marker = null) {
    const m = { seq: ++this.seq, ch: ch.id, v, marker, sent: this.tick, at: this.tick + ch.latency };
    this.flight.push(m); this.log.push(m); return m;
  }
  // checkpoint policies: every n ticks on one node (stop-the-world inside the node), or a coordinated snapshot
  every(n, nodeName) { this.schedule.push({ kind: 'every', n, node: nodeName }); return this; }
  at(t, nodeName, mode = 'independent') { this.schedule.push({ kind: 'at', t, node: nodeName, mode }); return this; }
  putc(c) { const ch = String.fromCharCode(c & 255); if (this.output === 'direct') { this.screen.push(ch); this.screenAt.push(this.wall); } else this.pending.push(ch); }
  run({ until = Infinity, limit = 100000 } = {}) {
    // the first checkpoint is the image before anything has run: a crash before the next one restarts from it
    for (const s of this.schedule) if (s.kind === 'every' && !this.nodes[s.node].store.commits().length) this.nodes[s.node].checkpoint({ mode: 'local', boot: true });
    for (let guard = 0; guard < limit && this.tick < until; guard++) {
      // 1. messages that have arrived go into their channel's queue; markers go to the snapshot algorithm
      const now = this.flight.filter((m) => m.at <= this.tick).sort((a, b) => a.at - b.at || a.seq - b.seq);
      this.flight = this.flight.filter((m) => m.at > this.tick);
      for (const m of now) this.arrive(m);
      // 2. every process runs one slice of at most `quantum` steps, or until it waits or ends
      let busy = false;
      for (const n of Object.values(this.nodes)) for (const p of n.procs) if (n.slice(p)) busy = true;
      // 3. checkpoints due at the end of this tick
      for (const s of this.schedule) {
        if (s.kind === 'every' && this.tick > 0 && this.tick % s.n === 0) this.nodes[s.node].checkpoint({ mode: 'local' });
        if (s.kind === 'at' && s.t === this.tick) this.nodes[s.node].checkpoint({ mode: s.mode });
      }
      this.trace.push({ tick: this.tick, wall: this.wall, screen: this.screen.length, steps: this.procs().reduce((x, p) => x + p.machine.counters.steps, 0), procs: Object.fromEntries(this.procs().map((p) => [p.name, { status: p.status === 'running' && p.machine.status === 'suspended' ? 'waiting' : p.status, steps: p.machine.counters.steps }])) });
      this.tick++; this.wall++;
      // nothing left to do: no process can run and no message is on its way
      const live = this.procs().filter((p) => p.status === 'running');
      const canRun = live.some((p) => p.machine.status !== 'suspended' || this.channels[p.handles[p.waiting].ch].queue.length);
      if (!canRun && !this.flight.length) {
        if (this.output === 'commit' && this.pending.length) for (const n of Object.values(this.nodes)) n.checkpoint({ mode: 'local' });   // a last checkpoint releases the output
        this.quiet = true; break;
      }
    }
    return this;
  }
  arrive(m) {
    const ch = this.channels[m.ch], [tn] = ch.to.split('/'), node = this.nodes[tn];
    if (m.marker !== null) return node.marker(ch, m.marker);
    ch.queue.push(m.v);
    for (const s of Object.values(this.snapshots)) if (s.recording.has(ch.id)) s.channelState[ch.id].push(m.v);   // Chandy–Lamport
  }
  procs() { return Object.values(this.nodes).flatMap((n) => n.procs); }

  // A restart: a new world built from the stores of the old one, at the last epoch every node has committed.
  // The screen and the stores are outside the crash; everything else is rebuilt from the store.
  // With elsewhere: true the new world is another machine: it gets its own screen, and the old world may run on.
  static restart(old, { downtime = 0, epoch, elsewhere = false } = {}) {
    const w = new World({ quantum: old.quantum, output: old.output, incremental: old.incremental });
    if (!elsewhere) { w.screen = old.screen; w.screenAt = old.screenAt; }
    w.wall = old.wall + downtime; w.schedule = old.schedule; w.restarts = (old.restarts || 0) + 1;
    const names = Object.keys(old.nodes);
    const common = epoch ?? Math.max(-1, ...old.nodes[names[0]].store.commits().filter((e) => names.every((n) => old.nodes[n].store.commits().includes(e))));
    if (common < 0) throw new Error('restart: no checkpoint has committed on every node');
    w.epoch = common;
    for (const n of names) {
      const node = w.node(n); node.store = old.nodes[n].store; node.epochs = old.nodes[n].epochs;
      const E = node.store.epoch(common);
      w.tick = Math.max(w.tick, E.kernel.tick + 1);
      for (const [name, r] of Object.entries(E.procs)) node.restoreProc(name, r, E.code[r.hash], E.memory[name] || new Uint8Array(r.memLen));
      node.restored = E.kernel;
    }
    w.channels = old.channels.map((c) => ({ ...c, queue: [] }));
    for (const n of names) {
      const K = w.nodes[n].restored;
      for (const [id, q] of Object.entries(K.queues)) w.channels[id].queue = q.slice();
      for (const m of K.flight) w.flight.push({ ...m, at: w.tick - 1 + (m.at - K.tick) });           // local messages in flight
      for (const [id, vals] of Object.entries(K.channelState || {})) for (const v of vals) w.send(w.channels[id], v);   // recorded in transit
    }
    w.seq = Math.max(0, ...w.flight.map((m) => m.seq));
    return w;
  }
}

class Node {
  constructor(world, name) { this.world = world; this.name = name; this.procs = []; this.store = new Store(); this.epochs = 0; this.restored = null; }
  proc(name) { const p = this.procs.find((q) => q.name === name); if (!p) throw new Error(`no process ${name} on ${this.name}`); return p; }
  spawn(name, bytes, { fuel = 1e7 } = {}) {
    const mod = decode(bytes), v = validate(mod);
    if (!v.ok) throw new Error(`${name}: ${v.error}`);
    const p = { name, node: this, bytes, hash: hash(bytes), mod, handles: [], status: 'running', wake: undefined, waiting: null };
    p.machine = new Machine(mod, this.imports(p), { fuel });
    p.machine.call('_start');
    this.procs.push(p);
    return p;
  }
  imports(p) {
    const W = this.world;
    return {
      os: {
        putc: (c) => W.putc(c),
        getc: () => -1,
        clock: () => W.wall,                                    // the host's clock: not part of any checkpoint
        send: (h, v) => { const d = p.handles[h]; if (!d || d.kind !== 'out') return; W.send(W.channels[d.ch], v); },
        recv: (h) => {
          const d = p.handles[h], ch = W.channels[d.ch];
          if (ch.queue.length) return ch.queue.shift();
          p.waiting = h; return Machine.SUSPEND;
        },
      },
    };
  }
  // one slice: resume a waiting process if its channel has a value, then run at most `quantum` steps
  slice(p) {
    if (p.status !== 'running') return false;
    const m = p.machine, W = this.world;
    if (m.status === 'suspended') {
      const ch = W.channels[p.handles[p.waiting].ch];
      if (!ch.queue.length) return false;
      p.waiting = null; m.resume(ch.queue.shift());
    }
    m.run(W.quantum);
    if (m.status === 'done' || m.status === 'trapped') p.status = m.status === 'done' ? 'exited' : 'trapped';
    return true;
  }

  /* ---------- checkpoints ---------- */
  // mode 'local': stop this node's world and record all of it (its processes, and the channels it alone holds).
  // mode 'independent': the same, at this node's own time, with nothing recorded about messages between nodes.
  // mode 'markers': Chandy and Lamport's algorithm across every node; see marker().
  checkpoint({ mode = 'local', boot = false } = {}) {
    const W = this.world;
    if (mode === 'markers') return this.startSnapshot();
    const e = this.epochs++;
    this.record(e, { channelState: {}, ...(boot ? { tick: W.tick - 1 } : {}) });
    this.commit(e);
    return e;
  }
  record(e, extra) {
    const W = this.world, S = this.store;
    for (const p of this.procs) {
      if (!S.codes.has(p.hash)) { S.write({ type: 'code', hash: p.hash, hex: hex(p.bytes) }); S.codes.add(p.hash); }
      // the machine's snapshot without its memory, which goes into the store block by block below
      const m = p.machine, whole = m.memory; m.memory = new Uint8Array(0);
      const snap = m.snapshot(); m.memory = whole; delete snap.memory;
      S.write({ type: 'proc', epoch: e, name: p.name, hash: p.hash, snap, memLen: p.machine.memory.length, handles: p.handles, status: p.status, waiting: p.waiting });
      // only the blocks that differ from what the store already holds are written
      const mem = p.machine.memory, prev = (this.shadow ||= {})[p.name] || new Uint8Array(mem.length);
      for (let i = 0; i * BLOCK < mem.length; i++) {
        const a = mem.subarray(i * BLOCK, (i + 1) * BLOCK), b = prev.subarray(i * BLOCK, (i + 1) * BLOCK);
        let same = !W.incremental ? false : a.length === b.length;
        if (same) for (let j = 0; j < a.length; j++) if (a[j] !== b[j]) { same = false; break; }
        if (!same) S.write({ type: 'block', epoch: e, proc: p.name, i, hex: hex(a) });
      }
      this.shadow[p.name] = Uint8Array.from(mem);
    }
    const mine = (ch) => ch.to.split('/')[0] === this.name;
    const queues = {}, flight = [];
    for (const ch of W.channels) if (mine(ch)) queues[ch.id] = ch.queue.slice();
    for (const m of W.flight) { const ch = W.channels[m.ch]; if (m.marker === null && !W.cross(ch) && mine(ch)) flight.push({ ...m }); }
    S.write({ type: 'kernel', epoch: e, node: this.name, tick: W.tick, queues, flight, ...extra });
    W.trace.push({ tick: extra.tick ?? W.tick, checkpoint: { node: this.name, epoch: e }, steps: W.procs().reduce((x, p) => x + p.machine.counters.steps, 0) });
  }
  commit(e) {
    const W = this.world;
    this.store.write({ type: 'commit', epoch: e });
    if (W.output === 'commit') { for (const ch of W.pending) { W.screen.push(ch); W.screenAt.push(W.wall); } W.pending = []; }   // output held until the state that made it is durable
  }
  // Chandy–Lamport. The initiator records its state and sends a marker on every channel leaving the node. A node that
  // receives its first marker records its state, and records each other incoming channel's state as the messages
  // that arrive on it after the recording and before that channel's marker.
  startSnapshot() {
    const W = this.world, id = `s${Object.keys(W.snapshots).length}`;
    const snap = (W.snapshots[id] = { id, epoch: this.epochs, recorded: new Set(), recording: new Set(), channelState: {}, done: false });
    this.recordForSnapshot(snap);
    return snap;
  }
  recordForSnapshot(snap, viaChannel = null) {
    const W = this.world;
    snap.recorded.add(this.name);
    for (const ch of W.channels) if (W.cross(ch) && ch.to.split('/')[0] === this.name && ch.id !== viaChannel) { snap.recording.add(ch.id); snap.channelState[ch.id] = []; }
    if (viaChannel !== null) snap.channelState[viaChannel] = [];
    this.epochs = Math.max(this.epochs, snap.epoch);
    this.record(snap.epoch, { channelState: {} });
    for (const ch of W.channels) if (W.cross(ch) && ch.from.split('/')[0] === this.name) W.send(ch, 0, snap.id);
  }
  marker(ch, id) {
    const W = this.world, snap = W.snapshots[id];
    if (!snap.recorded.has(this.name)) this.recordForSnapshot(snap, ch.id);
    else snap.recording.delete(ch.id);
    // complete when every node has recorded and every incoming cross channel has seen its marker
    if (Object.keys(W.nodes).every((n) => snap.recorded.has(n)) && snap.recording.size === 0 && !snap.done) {
      snap.done = true;
      for (const n of Object.values(W.nodes)) {
        const state = {}; for (const [cid, vals] of Object.entries(snap.channelState)) if (W.channels[cid].to.split('/')[0] === n.name) state[cid] = vals.slice();
        n.store.write({ type: 'channels', epoch: snap.epoch, node: n.name, channelState: state });
        n.commit(snap.epoch); n.epochs = snap.epoch + 1;
      }
    }
  }
  restoreProc(name, r, codeHex, memory) {
    const bytes = unhex(codeHex), mod = decode(bytes);
    const p = { name, node: this, bytes, hash: r.hash, mod, handles: r.handles.map((h) => ({ ...h })), status: r.status, wake: undefined, waiting: r.waiting };
    p.machine = Machine.restore(mod, this.imports(p), { ...r.snap, memory: Array.from(memory) });
    (this.shadow ||= {})[name] = Uint8Array.from(memory);   // what the store holds: the next checkpoint writes only changes
    this.procs.push(p);
    return p;
  }
}

// the kernel record of a coordinated snapshot is written before the channel states are known; restart() reads them
const epochOf = Store.prototype.epoch;
Store.prototype.epoch = function (e) {
  const out = epochOf.call(this, e);
  for (const r of this.records()) if (r.type === 'channels' && r.epoch === e && out.kernel) out.kernel.channelState = r.channelState;
  return out;
};

/* ---------- pre-initialization: run a module's initializer once and persist the result as a new module ---------- */
// The initializer may not call imports (they would reach the world, which a snapshot cannot capture): every import
// traps. Linear memory's non-zero bytes become data segments; mutable globals keep their values.
function preinit(src, { init = 'wizer.initialize' } = {}) {
  const { wat } = require('book:lib/wat');
  const bytes = wat(src), mod = decode(bytes);
  const refuse = {}; for (const im of mod.imports) (refuse[im.module] ||= {})[im.name] = () => { throw new Trap(`the initializer called ${im.module}.${im.name}`); };
  const m = new Machine(mod, refuse, { fuel: 1e7 });
  m.call(init); m.run();
  if (m.status !== 'done') return { ok: false, error: m.trapped ? m.trapped.message : m.status, steps: m.counters.steps };
  // runs of non-zero bytes, joined across gaps shorter than 8 zero bytes
  const mem = m.memory, runs = [];
  for (let i = 0; i < mem.length; i++) if (mem[i]) {
    let j = i; let last = i;
    while (j < mem.length && j - last < 8) { if (mem[j]) last = j; j++; }
    runs.push([i, last + 1]); i = last;
  }
  const esc = (u8) => [...u8].map((b) => (b >= 32 && b < 127 && b !== 34 && b !== 92 ? String.fromCharCode(b) : '\\' + b.toString(16).padStart(2, '0'))).join('');
  const data = runs.map(([a, b]) => `  (data (i32.const ${a}) "${esc(mem.subarray(a, b))}")`).join('\n');
  let out = src.replace(/\n\s*\(data [^\n]*\)/g, '').replace(/(\n\s*\(memory [^\n]*\))/, `$1\n${data}`);
  let gi = 0; out = out.replace(/\(global (\$\w+) \(mut i32\) \(i32\.const -?\d+\)\)/g, (all, name) => `(global ${name} (mut i32) (i32.const ${m.globals[gi++]}))`);
  return { ok: true, src: out, bytes: wat(out), steps: m.counters.steps, runs, dataBytes: runs.reduce((s, [a, b]) => s + b - a, 0) };
}

module.exports = { World, Node, Store, preinit, BLOCK, EPIPE, hash };

// The chapter's scenarios; the figures, sketches and check all call these.
// office: one node, three processes: count prints a to z, producer sends A to T to consumer, which prints them.
function office({ every = 10, output = 'direct', quantum = 50, incremental = true } = {}) {
  const { wat } = require('book:lib/wat'), P = require('book:lib/programs-20');
  const w = new World({ quantum, output, incremental });
  const a = w.node('A');
  a.spawn('count', wat(P.count)); a.spawn('producer', wat(P.producer)); a.spawn('consumer', wat(P.consumer));
  w.channel('A/producer', 'A/consumer', 1);
  if (every) w.every(every, 'A');
  return w;
}
// run office until `crash`, then restart from the last committed checkpoint after `downtime` ticks and run to the end
function crashAndRestart({ crash, downtime = 5, ...opts } = {}) {
  const w = office(opts).run({ until: crash });
  const before = { screen: w.screen.join(''), tick: w.tick, steps: Object.fromEntries(w.procs().map((p) => [p.name, p.machine.counters.steps])) };
  const r = World.restart(w, { downtime });
  const at = { epoch: r.epoch, tick: r.tick, steps: Object.fromEntries(r.procs().map((p) => [p.name, p.machine.counters.steps])) };
  r.run();
  return { old: w, world: r, before, at, screen: r.screen.join('') };
}
// banks: two nodes, one account on each (80 and 20), paying each other over a link of latency L
function banks({ L = 5, a = 80, b = 20 } = {}) {
  const { wat } = require('book:lib/wat'), P = require('book:lib/programs-20');
  const w = new World({ quantum: 50 });
  w.node('A').spawn('bank', wat(P.bank(a))); w.node('B').spawn('bank', wat(P.bank(b)));
  w.channel('A/bank', 'B/bank', L, { out: 0, in: 1 });
  w.channel('B/bank', 'A/bank', L, { out: 0, in: 1 });
  return w;
}
const balance = (mem) => new DataView(mem.buffer, mem.byteOffset).getInt32(0, true);
// the money in a live world: both balances, the queues, and the payments on the links
function money(w) {
  return w.procs().reduce((s, p) => s + balance(p.machine.memory), 0) + w.channels.reduce((s, c) => s + c.queue.reduce((x, y) => x + y, 0), 0) + w.flight.filter((m) => m.marker === null).reduce((s, m) => s + m.v, 0);
}
// the money in a recorded global state: balances and queues from each node's store, plus recorded channel states
function recorded(w, epoch) {
  const names = Object.keys(w.nodes);
  const e = epoch ?? Math.max(...w.nodes[names[0]].store.commits().filter((x) => names.every((n) => w.nodes[n].store.commits().includes(x))));
  const parts = {}; let total = 0;
  for (const n of names) {
    const E = w.nodes[n].store.epoch(e), bal = balance(E.memory.bank);
    const queued = Object.values(E.kernel.queues).flat(), inTransit = Object.values(E.kernel.channelState || {}).flat();
    parts[n] = { tick: E.kernel.tick, balance: bal, queued, inTransit };
    total += bal + queued.reduce((x, y) => x + y, 0) + inTransit.reduce((x, y) => x + y, 0);
  }
  return { epoch: e, total, parts };
}
Object.assign(module.exports, { office, crashAndRestart, banks, money, recorded, balance });
