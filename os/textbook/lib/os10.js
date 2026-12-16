// lib/os10.js — OS-10 "Bazaar": kernels that pass capabilities to each other across a simulated network.
// Chapter 19 builds it. Each kernel runs processes on the teaching machine; a process names objects only through
// handles (its c-list), and a handle may name an object on another kernel. Between each pair of kernels the two sides
// keep four tables, as E's CapTP does: exports and imports (references), questions and answers (calls in progress).
//
//   const { Net } = require('book:lib/os10');
//   const net = new Net({ handoff: true, gc: 'counted' });
//   const k1 = net.kernel('K1'), k2 = net.kernel('K2'); net.link('K1', 'K2', 5);
//   k2.spawn('dirs', wat(P.dirs));
//   const c = k1.spawn('walk', wat(P.walk({ depth: 3 })), { handles: [k1.bootstrap('K2')] });
//   net.run(); c.output, c.machine.counters, net.log, net.stats()
//
// Self-contained (STYLE §10): it uses only lib/machine.js. Its link is simpler than Chapter 16's: every message takes
// the link's latency in ticks, whatever its size, and arrives in the order it was sent on that link.
'use strict';
const { decode, validate, Machine } = require('book:lib/machine');

const EPIPE = -32, EACCES = -13, EBADF = -9, EINVAL = -22;

/* ---------- references: what a handle can name ---------- */
// object  — an object served by a process on this kernel: messages to it go to that process's inbox
// import  — a remote reference: entry `pos` of this kernel's import table for `peer`
// promise — the eventual result of a message; `question` is set while the answer is decided on another kernel
let NEXTID = 1;
const ref = (kind, home, fields) => ({ id: NEXTID++, kind, home, rc: 0, ...fields });
const isRef = (v) => v !== null && typeof v === 'object' && 'kind' in v;

class Net {
  constructor({ handoff = true, gc = 'counted', record = false, names = {} } = {}) {
    this.handoff = handoff; this.gc = gc; this.record = record; this.names = names;
    this.time = 0; this.seq = 0; this.queue = []; this.kernels = {}; this.links = {}; this.log = []; this.events = []; this.frames = [];
    this.timers = [];
  }
  kernel(name) { return (this.kernels[name] = new Kernel(this, name)); }
  key(a, b) { return a < b ? `${a}-${b}` : `${b}-${a}`; }
  link(a, b, latency = 5) { this.links[this.key(a, b)] = { a, b, latency, up: true, last: { [a]: 0, [b]: 0 } }; return this; }
  linked(a, b) { const l = this.links[this.key(a, b)]; return !!(l && l.up); }
  // put a message on the link from `from` to `to`; it arrives `latency` later, after every earlier message on that link
  send(from, to, msg) {
    const l = this.links[this.key(from, to)];
    if (!l) throw new Error(`no link between ${from} and ${to}`);
    const entry = { seq: ++this.seq, from, to, sent: this.time, at: Math.max(this.time + l.latency, l.last[from]), msg, text: show(msg, this.names) };
    l.last[from] = entry.at;
    this.log.push(entry);
    if (!l.up) { entry.lost = true; return entry; }
    this.queue.push(entry);
    return entry;
  }
  // at time t, the link fails: messages in flight on it are lost, and both kernels break every reference across it
  sever(a, b, t) { this.timers.push({ at: t, fn: () => { const l = this.links[this.key(a, b)]; l.up = false; for (const e of this.queue) if (this.key(e.from, e.to) === this.key(a, b)) e.lost = true; this.queue = this.queue.filter((e) => !e.lost); this.kernels[a].severed(b); this.kernels[b].severed(a); this.note(null, null, `link ${a}–${b} severed`); } }); }
  note(kernel, proc, text) { this.events.push({ t: this.time, kernel: kernel && kernel.name, proc: proc && proc.name, text }); }
  frame(text) { if (this.record) this.frames.push({ t: this.time, text, tables: this.tables(), procs: this.procStates() }); }
  procStates() { const out = {}; for (const k of Object.values(this.kernels)) for (const p of k.procs) out[p.name] = { status: p.status, waiting: p.machine.status === 'suspended' ? (p.receiving ? 'recv' : `wait h${p.waitingOn}`) : null, output: p.output, steps: p.machine.counters.steps, crossings: p.machine.counters.crossings }; return out; }
  // run every runnable process until all wait; then advance time to the next arrival; repeat until nothing happens
  run(limit = 100000) {
    for (let guard = 0; guard < limit; guard++) {
      this.runProcesses();
      this.frame('tick');
      const next = Math.min(...this.queue.map((e) => e.at), ...this.timers.map((x) => x.at), ...this.spawnTimes());
      if (!isFinite(next)) break;
      this.time = next;
      for (const x of this.timers.filter((x) => x.at === next)) x.fn();
      this.timers = this.timers.filter((x) => x.at !== next);
      const now = this.queue.filter((e) => e.at === next).sort((a, b) => a.seq - b.seq);
      this.queue = this.queue.filter((e) => e.at !== next);
      for (const e of now) { e.delivered = true; this.kernels[e.to].receive(e.from, e.msg); this.frame(`${e.from}→${e.to}: ${e.text}`); }
    }
    return this;
  }
  spawnTimes() { const out = []; for (const k of Object.values(this.kernels)) for (const p of k.procs) if (p.status === 'unborn') out.push(p.at); return out; }
  runProcesses() {
    let progress = true;
    while (progress) {
      progress = false;
      for (const k of Object.values(this.kernels)) for (const p of k.procs) if (k.runnable(p)) { k.runSlice(p); progress = true; }
    }
  }
  stats() {
    const by = {}; for (const e of this.log) by[e.msg.op] = (by[e.msg.op] || 0) + 1;
    return { messages: this.log.length, byOp: by, time: this.time };
  }
  tables() { const out = {}; for (const [n, k] of Object.entries(this.kernels)) out[n] = k.tables(); return out; }
}

class Kernel {
  constructor(net, name) {
    this.net = net; this.name = name; this.procs = []; this.sessions = {}; this.boot = null; this.gifts = {}; this.withdrawals = {}; this.nextGift = 1;
  }
  session(peer) {
    return (this.sessions[peer] ||= { peer, exports: new Map(), exportOf: new Map(), imports: new Map(), questions: new Map(), answers: new Map(), nextExport: 1, nextQuestion: 1 });
  }
  // a handle to `peer`'s bootstrap object: import position 0, by convention, on every link
  bootstrap(peer) { return this.importAt(peer, 0, false); }
  importAt(peer, pos, counted = true) {
    const s = this.session(peer);
    let e = s.imports.get(pos);
    if (!e) { e = { ref: ref('import', this, { peer, pos }), wire: 0 }; s.imports.set(pos, e); }
    if (counted) e.wire++;
    return e.ref;
  }

  /* ---------- processes ---------- */
  spawn(name, bytes, { handles = [], at = 0, fuel = 1e6 } = {}) {
    const mod = decode(bytes), v = validate(mod);
    if (!v.ok) throw new Error(`${name}: ${v.error}`);
    const p = { name, kernel: this, mod, handles: [], inbox: [], out: [], status: 'unborn', at, fuel, current: null, wake: undefined, waitingOn: null, log: [] };
    for (const r of handles) this.grant(p, r);
    p.machine = new Machine(mod, this.imports(p), { fuel });
    Object.defineProperty(p, 'output', { get: () => p.out.map((c) => (c < 0 ? '!' : String.fromCharCode(c & 255))).join('') });
    this.procs.push(p);
    return p;
  }
  grant(p, r) { r.rc++; p.handles.push(r); return p.handles.length - 1; }
  handle(p, h) { const r = p.handles[h]; if (h < 0 || !r) throw new Error(`${p.name}: bad handle ${h}`); return r; }
  runnable(p) {
    if (p.status === 'unborn') { if (p.at > this.net.time) return false; p.status = 'running'; p.started = this.net.time; p.machine.call('_start'); this.net.note(this, p, 'starts'); return true; }
    if (p.status !== 'running') return false;
    if (p.machine.status === 'suspended') return p.wake !== undefined;
    return p.machine.status === 'running';
  }
  runSlice(p) {
    const m = p.machine;
    if (m.status === 'suspended') { const v = p.wake; p.wake = undefined; m.resume(v); }
    while (m.status === 'running') m.step();
    if (m.status === 'done' || m.status === 'trapped' || m.status === 'out of fuel') this.exit(p);
  }
  exit(p) {
    p.status = p.machine.status === 'done' ? 'exited' : p.machine.status; p.ended = this.net.time;
    this.net.note(this, p, p.machine.status === 'done' ? 'exits' : `stops: ${p.machine.status}`);
    for (let h = 0; h < p.handles.length; h++) if (p.handles[h]) { const r = p.handles[h]; p.handles[h] = null; this.decref(r); }
  }
  // the system-call table: every process gets the same functions, bound to itself
  imports(p) {
    const K = this, SUSPEND = Machine.SUSPEND;
    return {
      os: { putc: (c) => { p.out.push(c); } },
      cap: {
        send: (h, method, arg, c) => {
          const target = K.handle(p, h), cap = c >= 0 ? K.handle(p, c) : null;
          if (cap) cap.rc++;                                   // the message holds its capability until it is consumed
          const pr = ref('promise', K, { state: 'pending', queue: [], waiters: [], listeners: [] });
          const ph = K.grant(p, pr);
          K.net.note(K, p, `send h${h}.${method}(${arg}${c >= 0 ? `, h${c}` : ''}) → h${ph}`);
          K.deliver(target, { method, arg, cap, resolver: pr });
          return ph;
        },
        wait: (h) => {
          const r = K.shorten(K.handle(p, h));
          if (r.kind === 'promise' && r.state === 'pending') { p.waitingOn = h; r.waiters.push((v) => { p.wake = v; p.waitingOn = null; K.net.note(K, p, `wait h${h} → ${v}`); }); return SUSPEND; }
          const v = K.valueOf(r); K.net.note(K, p, `wait h${h} → ${v}`); return v;
        },
        make: (tag) => { const o = ref('object', K, { proc: p, tag }); return K.grant(p, o); },
        publish: (h) => { const r = K.handle(p, h); r.rc++; K.boot = r; return 0; },
        recv: (buf) => {
          p.recvBuf = buf;
          if (p.inbox.length) { K.accept(p, p.inbox.shift()); return 0; }
          p.receiving = true; return SUSPEND;
        },
        reply: (v, c) => {
          const r = p.current; p.current = null;
          if (!r) return EINVAL;
          if (c >= 0) K.resolve(r, K.handle(p, c)); else K.resolve(r, v);
          return 0;
        },
        drop: (h) => { const r = p.handles[h]; if (!r) return EBADF; p.handles[h] = null; K.decref(r); return 0; },
      },
    };
  }
  // a message reaches the process that serves its object: write it into the process's memory (copy-out)
  accept(p, msg) {
    const capH = msg.cap ? this.grant(p, msg.cap) : -1;
    this.consume(msg);
    const dv = p.machine.view(), b = p.recvBuf;
    dv.setInt32(b, msg.tag, true); dv.setInt32(b + 4, msg.method, true); dv.setInt32(b + 8, msg.arg, true); dv.setInt32(b + 12, capH, true);
    p.current = msg.resolver;
    this.net.note(this, p, `recv #${msg.tag}.${msg.method}(${msg.arg}${capH >= 0 ? `, h${capH}` : ''})`);
  }

  /* ---------- promises ---------- */
  shorten(r) { while (r.kind === 'promise' && r.state === 'fulfilled' && isRef(r.value)) r = r.value; return r; }
  valueOf(r) {
    if (r.kind === 'promise') return r.state === 'broken' ? r.error : r.value;   // data
    if (r.kind === 'import' && r.broken) return EPIPE;
    return 0;                                                                       // a reference
  }
  resolve(pr, v) {
    if (pr.state !== 'pending') return;
    if (isRef(v)) { v.rc++; const t = this.shorten(v); if (t.kind === 'promise' && t.state === 'broken') return this.breakPromise(pr, t.error); }
    pr.state = 'fulfilled'; pr.value = v;
    const t = isRef(v) ? this.shorten(v) : v;
    if (isRef(t) && t.kind === 'promise') {   // resolved to another pending promise: settle when it does
      t.listeners.push(() => this.settleWaiters(pr));
    } else this.settleWaiters(pr);
    const q = pr.queue; pr.queue = [];
    for (const msg of q) this.deliver(isRef(v) ? v : v, msg);
    for (const f of pr.listeners.splice(0)) f();
  }
  settleWaiters(pr) { const t = this.shorten(pr); const v = this.valueOf(t); for (const w of pr.waiters.splice(0)) w(v); }
  breakPromise(pr, code) {
    if (pr.state !== 'pending') return;
    pr.state = 'broken'; pr.error = code;
    for (const w of pr.waiters.splice(0)) w(code);
    for (const msg of pr.queue.splice(0)) this.fail(msg, code);   // contagion: what was sent to a broken promise breaks too
    for (const f of pr.listeners.splice(0)) f();
  }

  /* ---------- delivering a message to whatever a reference designates ---------- */
  consume(msg) { if (msg.cap) { const c = msg.cap; msg.cap = null; this.decref(c); } }
  fail(msg, code) { if (msg.resolver) this.breakPromise(msg.resolver, code); this.consume(msg); }
  deliver(target, msg) {
    if (!isRef(target)) return this.fail(msg, EINVAL);
    const t = this.shorten(target);                 // follow promises that have already become references
    if (t.kind === 'object') return this.toInbox(t.proc, t.tag, msg);         // served on this kernel
    if (t.kind === 'promise' && t.state === 'pending')
      return t.question && t.question.live ? this.wireDeliver(t.question.peer, { answer: t.question.pos }, msg)   // pipelining
                                           : t.queue.push(msg);               // decided here: wait in the promise
    if (t.kind === 'import' && !t.broken) return this.wireDeliver(t.peer, { export: t.pos }, msg);
    this.fail(msg, t.kind === 'promise' && t.state === 'broken' ? t.error : t.kind === 'promise' ? EINVAL : EPIPE);
  }
  toInbox(p, tag, msg) {
    if (p.status !== 'running') return this.fail(msg, EPIPE);
    const m = { ...msg, tag };
    if (p.receiving) { p.receiving = false; this.accept(p, m); p.wake = 0; } else p.inbox.push(m);
  }
  wireDeliver(peer, to, msg) {
    const s = this.session(peer);
    let answer = null;
    if (msg.resolver) { answer = s.nextQuestion++; s.questions.set(answer, msg.resolver); msg.resolver.question = { peer, pos: answer, live: true }; }
    this.net.send(this.name, peer, { op: 'deliver', to, method: msg.method, arg: msg.arg, cap: msg.cap ? this.encode(msg.cap, peer) : null, answer });
    this.consume(msg);
  }

  /* ---------- references on the wire: descriptors, named from the receiver's point of view ---------- */
  encode(v, peer) {
    if (!isRef(v)) return { data: v };
    const r = this.shorten(v);
    if (r.kind === 'promise' && r.state !== 'pending') return r.state === 'broken' ? { broken: r.error } : { data: r.value };
    if (r.kind === 'import' && r.peer === peer) return { export: r.pos };                       // the reference goes home
    if (r.kind === 'promise' && r.question && r.question.live && r.question.peer === peer) return { answer: r.question.pos };
    if (r.kind === 'import' && this.net.handoff && this.net.linked(peer, r.peer)) {            // third-party handoff
      const id = `${this.name}g${this.nextGift++}`;
      this.net.send(this.name, r.peer, { op: 'deposit', gift: id, for: peer, target: { export: r.pos } });
      return { gift: id, at: r.peer };
    }
    // anything else is exported: a local object or promise, or (without handoff) a proxy for a third kernel's object
    const s = this.session(peer);
    let pos = s.exportOf.get(r.id);
    if (pos === undefined || !s.exports.has(pos)) {
      pos = this.net.gc === 'naive' ? lowestFree(s.exports) : s.nextExport++;
      s.exports.set(pos, { ref: r, count: 0 }); s.exportOf.set(r.id, pos); r.rc++;
    }
    s.exports.get(pos).count++;
    return { import: pos };
  }
  decode(d, peer) {
    if (d === null || d === undefined) return null;
    if ('data' in d) return d.data;
    if ('broken' in d) return ref('promise', this, { state: 'broken', error: d.broken, queue: [], waiters: [], listeners: [] });
    const s = this.session(peer);
    if ('import' in d) return this.importAt(peer, d.import);
    if ('export' in d) {
      if (d.export === 0 && this.boot) return this.boot;
      const e = s.exports.get(d.export);
      return e ? e.ref : ref('promise', this, { state: 'broken', error: EBADF, queue: [], waiters: [], listeners: [] });
    }
    if ('answer' in d) { const a = s.answers.get(d.answer); return a || ref('promise', this, { state: 'broken', error: EBADF, queue: [], waiters: [], listeners: [] }); }
    if ('gift' in d) {   // receiver of a handoff: withdraw the gift from the exporter; meanwhile, a promise
      const pr = ref('promise', this, { state: 'pending', queue: [], waiters: [], listeners: [] });
      const t = this.session(d.at), q = t.nextQuestion++;
      t.questions.set(q, pr); pr.question = { peer: d.at, pos: q, live: true };
      this.net.send(this.name, d.at, { op: 'withdraw', gift: d.gift, answer: q });
      return pr;
    }
    throw new Error('bad descriptor ' + JSON.stringify(d));
  }

  /* ---------- the other kernel's messages ---------- */
  receive(from, m) {
    const s = this.session(from);
    if (m.op === 'deliver') {
      const target = this.decode(m.to, from);
      let r = null;
      if (m.answer !== null) { r = ref('promise', this, { state: 'pending', queue: [], waiters: [], listeners: [] }); r.rc++; s.answers.set(m.answer, r); this.answerWhenSettled(from, m.answer, r); }
      const cap = this.decode(m.cap, from);
      if (isRef(cap)) cap.rc++;
      this.deliver(target, { method: m.method, arg: m.arg, cap, resolver: r });
    } else if (m.op === 'resolve') {
      const pr = s.questions.get(m.answer);
      const v = this.decode(m.value, from);
      if (pr) { pr.question.live = false; if (m.value && 'broken' in m.value) this.breakPromise(pr, m.value.broken); else this.resolve(pr, v); }
      if (isRef(v)) this.release(v);
    } else if (m.op === 'drop') {          // distributed garbage collection: the importer no longer needs these exports
      for (let i = 0; i < m.exports.length; i++) {
        const pos = m.exports[i], e = s.exports.get(pos); if (!e) continue;
        e.count = this.net.gc === 'naive' ? 0 : e.count - m.wire[i];
        if (e.count <= 0) { s.exports.delete(pos); s.exportOf.delete(e.ref.id); this.decref(e.ref); }
      }
    } else if (m.op === 'finish') {        // the questioner no longer needs the answer
      const a = s.answers.get(m.answer); if (a) { s.answers.delete(m.answer); this.decref(a); }
    } else if (m.op === 'deposit') {       // exporter of a handoff: the gifter leaves the gift for the receiver
      const r = this.decode(m.target, from); r.rc++;
      this.gifts[m.gift] = { for: m.for, ref: r, from };
      const ws = this.withdrawals[m.gift] || []; delete this.withdrawals[m.gift];
      for (const w of ws) if (this.gifts[m.gift]) this.hand(w.from, m.gift, w.r);
    } else if (m.op === 'withdraw') {
      // the answer exists at once, so that messages pipelined to the gift wait in it
      const r = ref('promise', this, { state: 'pending', queue: [], waiters: [], listeners: [] }); r.rc++;
      s.answers.set(m.answer, r); this.answerWhenSettled(from, m.answer, r);
      if (this.gifts[m.gift]) this.hand(from, m.gift, r);
      else (this.withdrawals[m.gift] ||= []).push({ from, r });   // it arrived before the deposit: hold it
    }
  }
  hand(from, id, r) {
    const g = this.gifts[id];
    if (g.for !== from) { this.breakPromise(r, EACCES); return; }   // a gift is for one receiver only
    delete this.gifts[id];
    this.resolve(r, g.ref); this.decref(g.ref);
  }
  answerWhenSettled(peer, pos, r) {
    const send = () => {
      const t = this.shorten(r);
      if (t.kind === 'promise' && t.state === 'pending') { t.listeners.push(send); return; }
      if (!this.net.linked(this.name, peer)) return;
      const value = r.state === 'broken' ? { broken: r.error } : t.kind === 'promise' && t.state === 'broken' ? { broken: t.error } : this.encode(r.value, peer);
      this.net.send(this.name, peer, { op: 'resolve', answer: pos, value });
    };
    r.listeners.push(send);
  }

  /* ---------- reference counts: when nothing on this kernel holds a remote reference, tell its exporter ---------- */
  release(r) { if (r.rc === 0) this.free(r); }
  decref(r) { if (--r.rc <= 0) this.free(r); }
  free(r) {
    if (r.freed) return; r.freed = true;
    if (r.kind === 'import') {
      const s = this.session(r.peer), e = s.imports.get(r.pos);
      if (e && e.ref === r) { s.imports.delete(r.pos); if (r.pos !== 0 && !r.broken && this.net.linked(this.name, r.peer)) this.net.send(this.name, r.peer, { op: 'drop', exports: [r.pos], wire: [e.wire] }); }
    } else if (r.kind === 'promise') {
      if (r.question && this.net.linked(this.name, r.question.peer)) {
        const s = this.session(r.question.peer); s.questions.delete(r.question.pos);
        this.net.send(this.name, r.question.peer, { op: 'finish', answer: r.question.pos });
      }
      if (r.state === 'fulfilled' && isRef(r.value)) this.decref(r.value);
    }
  }
  // the link to `peer` failed: every reference across it breaks, every call in progress on it breaks
  severed(peer) {
    const s = this.session(peer);
    for (const e of s.imports.values()) e.ref.broken = true;
    for (const pr of s.questions.values()) { pr.question.live = false; this.breakPromise(pr, EPIPE); }
    for (const e of s.exports.values()) this.decref(e.ref);
    s.exports.clear(); s.exportOf.clear(); s.answers.clear(); s.questions.clear();
  }

  /* ---------- what the figures and sketches draw ---------- */
  describe(r) {
    if (!isRef(r)) return String(r);
    if (r.kind === 'object') return `${r.proc.name}#${r.tag}`;
    if (r.kind === 'import') return `${r.peer} e${r.pos}${r.broken ? ' (broken)' : ''}`;
    if (r.state === 'pending') return r.question && r.question.live ? `promise: ${r.question.peer} q${r.question.pos}` : 'promise';
    if (r.state === 'broken') return `broken ${r.error}`;
    return isRef(r.value) ? this.describe(this.shorten(r)) : `= ${r.value}`;
  }
  tables() {
    const out = { sessions: {}, procs: {}, gifts: Object.entries(this.gifts).map(([id, g]) => [id, g.for, this.describe(g.ref)]) };
    for (const [peer, s] of Object.entries(this.sessions)) out.sessions[peer] = {
      exports: [...s.exports].map(([pos, e]) => [pos, this.describe(e.ref), e.count]),
      imports: [...s.imports].map(([pos, e]) => [pos, e.wire]),
      questions: [...s.questions].map(([pos, pr]) => [pos, pr.state]),
      answers: [...s.answers].map(([pos, a]) => [pos, a.state]),
    };
    for (const p of this.procs) out.procs[p.name] = p.handles.map((r, h) => (r ? [h, this.describe(r)] : null)).filter(Boolean);
    return out;
  }
}
function lowestFree(map) { let i = 1; while (map.has(i)) i++; return i; }

// A message as one line of text, for logs, figures and sketches, in the chapter's one notation: eN is position N of
// the export table of the kernel that serves the object (the importer holds the same N), qN is question N of the
// kernel that sent the message (answer N at its receiver). On the wire, descriptors are named from the receiver's
// point of view, as OCapN's draft names them; this text does not need to.
function show(m, names = {}) {
  const d = (x) => (x === null ? '' : 'data' in x ? (x.data >= 32 && x.data < 127 ? `'${String.fromCharCode(x.data)}'` : `${x.data}`) : 'import' in x ? `e${x.import}` : 'export' in x ? `e${x.export}` : 'answer' in x ? `q${x.answer}` : 'gift' in x ? `gift ${x.gift} at ${x.at}` : `broken ${x.broken}`);
  if (m.op === 'deliver') return `${d(m.to)}.${names[m.method] || 'm' + m.method}(${m.cap ? d(m.cap) : ''})${m.answer !== null ? ` → q${m.answer}` : ''}`;
  if (m.op === 'resolve') return `q${m.answer} = ${d(m.value)}`;
  if (m.op === 'drop') return `drop ${m.exports.map((p, i) => `e${p} ×${m.wire[i]}`).join(' ')}`;
  if (m.op === 'finish') return `finish q${m.answer}`;
  if (m.op === 'deposit') return `deposit ${m.gift} for ${m.for}: ${d(m.target)}`;
  if (m.op === 'withdraw') return `withdraw ${m.gift} → q${m.answer}`;
  return m.op;
}

// The chapter's scenarios, each a fresh network; the figures, sketches and check all call these.
function walk({ depth = 3, pipelined = false, latency = 5, record = false, sever = null } = {}) {
  const { wat } = require('book:lib/wat'), P = require('book:lib/programs-19');
  const net = new Net({ record, names: { 1: 'lookup', 2: 'read' } });
  const k1 = net.kernel('K1'), k2 = net.kernel('K2'); net.link('K1', 'K2', latency);
  const server = k2.spawn('dirs', wat(P.dirs));
  const client = k1.spawn('walk', wat(P.walk({ depth, pipelined })), { handles: [k1.bootstrap('K2')] });
  if (sever !== null) net.sever('K1', 'K2', sever);
  net.run();
  return { net, client, server, elapsed: client.ended - client.started, roundTrips: (client.ended - client.started) / (2 * latency) };
}
function handoff({ handoff = true, latency = 5, slow = null, crash = null, record = false } = {}) {
  const { wat } = require('book:lib/wat'), P = require('book:lib/programs-19');
  const net = new Net({ handoff, record, names: { 1: 'take', 2: 'next' } });
  const k1 = net.kernel('K1'), k2 = net.kernel('K2'), k3 = net.kernel('K3');
  net.link('K1', 'K2', latency); net.link('K1', 'K3', slow ?? latency); net.link('K2', 'K3', latency);
  const carol = k3.spawn('carol', wat(P.carol)), bob = k2.spawn('bob', wat(P.bob));
  const alice = k1.spawn('alice', wat(P.alice), { handles: [k1.bootstrap('K2'), k1.bootstrap('K3')] });
  if (crash !== null) { net.sever('K1', 'K2', crash); net.sever('K1', 'K3', crash); }   // K1 fails after Alice is done
  net.run();
  const hops = (a, b) => net.log.filter((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a)).length;
  return { net, alice, bob, carol, hops: { '1-2': hops('K1', 'K2'), '1-3': hops('K1', 'K3'), '2-3': hops('K2', 'K3') } };
}
function race({ gc = 'counted', latency = 4, second = 13, record = false } = {}) {
  const { wat } = require('book:lib/wat'), P = require('book:lib/programs-19');
  const net = new Net({ gc, record, names: { 1: 'get', 2: 'read' } });
  const k1 = net.kernel('K1'), k2 = net.kernel('K2'); net.link('K1', 'K2', latency);
  const server = k2.spawn('shared', wat(P.shared));
  const u1 = k1.spawn('user1', wat(P.user), { handles: [k1.bootstrap('K2')] });
  const u2 = k1.spawn('user2', wat(P.user), { handles: [k1.bootstrap('K2')], at: second });
  net.run();
  return { net, server, u1, u2 };
}

// order: why E needs embargoes. A client on K1 sends K2's echo object a reference to `mark`, an object on K1, and
// sends messages to the promise of the answer: one at once, one at t = 4 (after a call to K3), and one after the
// promise has become `mark`. `mark` prints the method number of each message it receives.
function order({ record = false } = {}) {
  const { wat } = require('book:lib/wat'), P = require('book:lib/programs-19');
  const net = new Net({ record, names: { 1: 'first', 2: 'second', 3: 'third', 7: 'tick', 9: 'give' } });
  const k1 = net.kernel('K1'), k2 = net.kernel('K2'), k3 = net.kernel('K3');
  net.link('K1', 'K2', 5); net.link('K1', 'K3', 2); net.link('K2', 'K3', 5);
  const mark = k1.spawn('mark', wat(P.mark)); net.runProcesses();          // mark publishes its object first
  k2.spawn('echo', wat(P.echo)); k3.spawn('carol', wat(P.carol)); net.runProcesses();
  const client = k1.spawn('order', wat(P.order), { handles: [k1.bootstrap('K2'), k1.boot, k1.bootstrap('K3')] });
  net.run();
  return { net, mark, client };
}

module.exports = { Net, Kernel, walk, handoff, race, order, show, EPIPE, EACCES, EBADF, EINVAL };
