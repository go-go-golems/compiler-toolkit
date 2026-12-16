// lib/os4.js — OS-4 "Postbox": a microkernel. The kernel keeps processes (one teaching-machine instance each),
// endpoints and a run queue, and nothing else. Drivers and file systems are ordinary processes ("servers"); a client
// reaches them only by typed messages that the kernel copies from one instance's linear memory into another's.
// Chapter 8 builds it; Chapter 9 adds a namespace and file layer (lib/fs9.js); Chapter 10 adds rights (lib/os5.js).
//
//   const { Postbox, contract } = require('book:lib/os4');
//   const k = new Postbox();
//   k.endpoint('console', CONSOLE);                                     // an endpoint typed by a channel contract
//   k.spawn('console', P.consoleServer, { handles: [['console', 'serve']], devices: ['console'] });
//   k.spawn('hello', P.hello4, { handles: ['console'] });
//   k.run() → { status, output, counters: { steps, crossings, ipc, bytes, switches, messages }, procs, log }
//
// The guest interface (imports), all in module "ipc"; h is an index into the caller's own handle table:
//   call(h, msg, len, buf, cap) → n     send a request and block until the reply; n = reply length, or an error
//   send(h, msg, len) → 0               send and block until a receiver has taken the message (no reply)
//   recv(h, buf, cap) → n               block until a message arrives on an endpoint this process serves
//   reply(msg, len) → 0                 answer the caller of the message last received
//   reply_recv(h, msg, len, buf, cap) → n   reply, then receive the next message: one crossing instead of two
//   post(h, msg, len) → 0               asynchronous: queue the message in the kernel and return at once
//   notify(h) → 0, wait(h) → count      a notification: a counter that a process can wait on
//   map() → address                     where the page shared with a peer (Postbox.share) starts, or −22
// and, for drivers only, module "dev": putc(c), getc() → c.
// Errors are Linux's numbers: −9 EBADF (no such handle), −13 EACCES (handle lacks the role), −14 EFAULT (buffer
// outside the caller's memory), −22 EINVAL (the message breaks the endpoint's contract, or does not fit), −32 EPIPE
// (the endpoint's server has trapped).
const { decode, validate, Machine, PAGE } = require('book:lib/machine');
const { wat } = require('book:lib/wat');

const ERR = { EBADF: -9, EACCES: -13, EFAULT: -14, EINVAL: -22, EPIPE: -32 };
const MAXMSG = 512;
const SUSPEND = Machine.SUSPEND;

// A channel contract (Singularity's idea, checked here at run time by the kernel): the message types an endpoint
// accepts, each with a direction ('in': client to server, 'out': server to client) and field types, and a state
// machine that says which message may come next. Tags are numbered from 1 in the order the messages are listed.
function contract(name, messages, states) {
  const tags = Object.keys(messages);
  const start = Object.keys(states)[0];
  return { name, messages, states, start, tags, tagOf: (m) => tags.indexOf(m) + 1, nameOf: (t) => tags[t - 1] };
}
// The field types the kernel can lift from a guest's memory: an i32 is 4 bytes; bytes, at most one and last,
// takes the rest of the message. Chapter 10 adds a 'handle' type.
const FIELDS = { i32: 4, bytes: 0, handle: 4 };
function fieldsOk(type, len) {
  const fixed = type.fields.reduce((s, f) => s + (f === 'bytes' ? 0 : FIELDS[f] ?? 4), 0);
  return type.fields.includes('bytes') ? len >= 4 + fixed : len === 4 + fixed;
}

// A message as text, for traces and figures: get("motd"), data(17 bytes), done(17).
function describe(name, type, raw) {
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength); let at = 4;
  const parts = type.fields.map((f) => {
    if (f === 'bytes') { const b = raw.subarray(at); const s = String.fromCharCode(...b); return b.length <= 8 && /^[\x20-\x7e]*$/.test(s) ? JSON.stringify(s) : `${b.length} bytes`; }
    const v = dv.getInt32(at, true); at += 4; return f === 'i32' ? String(v) : `${f} ${v}`;   // e.g. handle 2
  });
  return `${name}(${parts.join(', ')})`;
}

function makeConsole(input = '') {
  let i = 0; const out = [];
  return { out, putc(c) { out.push(c & 255); }, getc() { return i < input.length ? input.charCodeAt(i++) & 255 : -1; }, text() { return String.fromCharCode(...out); } };
}

class Postbox {
  constructor({ fuel = 2000000, trace = false, input = '', probe = null } = {}) {
    this.fuel = fuel; this.trace = trace; this.probe = probe;   // probe(p, kernel): called after every step, for figures
    this.procs = []; this.eps = new Map(); this.ready = [];
    this.con = makeConsole(input);
    this.counters = { bytes: 0, switches: 0, messages: 0, ipc: 0 };
    this.log = []; this.current = null; this.refusals = [];
    this.layers = [];                 // functions (p, kernel) → { module: { name: fn } }: services added by later chapters
    this.idle = null;                 // called when nothing is ready; returns true if it made something ready (a device)
  }
  // An endpoint: a kernel object that messages are sent to. It has no buffer for synchronous messages (a sender
  // waits until a receiver takes the message); `queue` > 0 gives it a bounded queue for asynchronous ones.
  endpoint(name, contract, { queue = 0 } = {}) {
    const ep = { id: this.eps.size, name, contract, receivers: [], senders: [], queue: [], capacity: queue, notes: 0, waiters: [] };
    this.eps.set(name, ep); return ep;
  }
  // A process: one instance on the teaching machine, its handle table, and the devices it may drive. A handle is
  // an endpoint name (the right to send) or [name, 'serve'] (the right to receive as its server).
  spawn(name, src, { handles = [], devices = [], fuel, ...extra } = {}) {
    const bytes = typeof src === 'string' ? wat(src) : src;
    const mod = decode(bytes), v = validate(mod);
    if (!v.ok) throw new Error(`${name}: rejected: ${v.error}`);
    const p = { pid: this.procs.length, name, mod, status: 'ready', wait: null, replyTo: null, shared: null, extra,
      handles: handles.map((h) => this.channel(h)), stats: { bytes: 0, ipc: 0, sent: 0, received: 0 } };
    p.m = new Machine(mod, this.imports(p, devices), { fuel: fuel ?? this.fuel });   // a missing import is a LinkError here
    this.procs.push(p);
    p.m.call('_start');
    this.ready.push(p);
    this.event(p, 'spawn', {});
    return p;
  }
  channel(h) {
    const [name, role] = Array.isArray(h) ? h : [h, 'send'];
    const ep = this.eps.get(name); if (!ep) throw new Error(`no endpoint ${name}`);
    return { ep, role, state: ep.contract ? ep.contract.start : null };
  }
  // Map one page into two processes: the bytes are the same, the addresses are not. The first sees the page as its
  // page 1 (address 65536), the second as its page 0. Both must declare exactly two pages and not grow them.
  share(nameA, nameB) {
    const a = this.procs.find((p) => p.name === nameA), b = this.procs.find((p) => p.name === nameB);
    for (const p of [a, b]) if (p.m.memory.length !== 2 * PAGE) throw new Error(`${p.name}: a shared page needs (memory 2)`);
    const buf = new ArrayBuffer(3 * PAGE), all = new Uint8Array(buf);
    all.set(a.m.memory.subarray(0, PAGE), 0); all.set(b.m.memory.subarray(PAGE), 2 * PAGE);
    a.m.memory = new Uint8Array(buf, 0, 2 * PAGE); b.m.memory = new Uint8Array(buf, PAGE, 2 * PAGE);
    a.shared = PAGE; b.shared = 0;
  }

  /* ---------- the guest interface ---------- */
  imports(p, devices) {
    const k = this, ipc = {};
    const counted = (f) => (...a) => { k.counters.ipc++; p.stats.ipc++; return f(...a.slice(0, -1)); };
    ipc.call = counted((h, ptr, len, buf, cap) => {
      const ch = k.handle(p, h, 'send'); if (typeof ch === 'number') return ch;
      const msg = k.lift(p, ch, ptr, len, 'in'); if (typeof msg === 'number') return msg;
      p.wait = { kind: 'reply', ch, buf, cap };
      k.deliver(ch, msg, p, true);
      return SUSPEND;
    });
    ipc.send = counted((h, ptr, len) => {
      const ch = k.handle(p, h, 'send'); if (typeof ch === 'number') return ch;
      const msg = k.lift(p, ch, ptr, len, 'in'); if (typeof msg === 'number') return msg;
      p.wait = { kind: 'send', ch };
      if (k.deliver(ch, msg, p, false)) { p.wait = null; return 0; }
      return SUSPEND;
    });
    ipc.post = counted((h, ptr, len) => {
      const ch = k.handle(p, h, 'send'); if (typeof ch === 'number') return ch;
      const msg = k.lift(p, ch, ptr, len, 'in'); if (typeof msg === 'number') return msg;
      const ep = ch.ep;
      if (ep.receivers.length) { k.handOver(ep.receivers.shift(), msg, p, false); return 0; }
      if (ep.queue.length < ep.capacity) { ep.queue.push({ msg, from: p }); k.event(p, 'queue', { ep: ep.name, tag: msg.name, len: msg.len, desc: msg.desc }); return 0; }
      p.wait = { kind: 'send', ch }; ep.senders.push({ msg, from: p, reply: false });       // the queue is full: wait
      k.event(p, 'block', { ep: ep.name, on: 'full queue' });
      return SUSPEND;
    });
    ipc.recv = counted((h, buf, cap) => k.recv(p, h, buf, cap));
    ipc.reply = counted((ptr, len) => k.reply(p, ptr, len));
    ipc.reply_recv = counted((h, ptr, len, buf, cap) => { const r = k.reply(p, ptr, len); return r < 0 ? r : k.recv(p, h, buf, cap); });
    ipc.notify = counted((h) => {
      const ch = k.handle(p, h, 'notify'); if (typeof ch === 'number') return ch;
      const ep = ch.ep; ep.notes++;
      if (ep.waiters.length) { const w = ep.waiters.shift(), n = ep.notes; ep.notes = 0; w.wait = null; k.wake(w, n, 'notified'); }
      return 0;
    });
    ipc.wait = counted((h) => {
      const ch = k.handle(p, h, 'notify'); if (typeof ch === 'number') return ch;
      const ep = ch.ep;
      if (ep.notes) { const n = ep.notes; ep.notes = 0; return n; }
      p.wait = { kind: 'wait', ep }; ep.waiters.push(p); k.event(p, 'block', { ep: ep.name, on: 'wait' });
      return SUSPEND;
    });
    ipc.map = counted(() => (p.shared === null ? ERR.EINVAL : p.shared));
    const imports = { ipc };
    if (devices.includes('console')) imports.dev = { putc: (c) => { k.con.putc(c); }, getc: () => k.con.getc() };
    for (const layer of k.layers) Object.assign(imports, layer(p, k));     // more kernel services (Chapters 9, 10)
    return imports;
  }

  // The channel behind handle h of process p, if it allows `use` ('send', 'serve' or 'notify'), else an error.
  // Chapter 10's kernel overrides this to check rights and revocation.
  handle(p, h, use) {
    const ch = p.handles[h]; if (!ch || !ch.ep) return ERR.EBADF;
    if (use === 'serve' && ch.role !== 'serve') return ERR.EACCES;
    return ch;
  }
  // Copy a message out of the sender's memory and check it against the endpoint's contract. The kernel checks its
  // own copy, never the guest's buffer, so the sender cannot change the message after the check.
  lift(p, ch, ptr, len, dir) {
    const mem = p.m.memory; ptr >>>= 0;
    if (ch.ep.dead) return this.refuse(p, ch, ERR.EPIPE, 'its server has failed');
    if (len < 4 || len > MAXMSG) return this.refuse(p, ch, ERR.EINVAL, `length ${len}`);
    if (ptr + len > mem.length) return this.refuse(p, ch, ERR.EFAULT, `${ptr}+${len} is outside memory`);
    const raw = mem.slice(ptr, ptr + len); this.copied(p, len);
    const tag = new DataView(raw.buffer).getInt32(0, true), C = ch.ep.contract;
    if (!C) { this.counters.messages++; return { tag, name: String(tag), raw, len, desc: `message(${len} bytes)` }; }
    const name = C.nameOf(tag), type = C.messages[name];
    if (!type) return this.refuse(p, ch, ERR.EINVAL, `tag ${tag} is not a message of ${C.name}`);
    if (type.dir !== dir) return this.refuse(p, ch, ERR.EINVAL, `${name} goes the other way`);
    const next = C.states[ch.state] && C.states[ch.state][name];
    if (!next) return this.refuse(p, ch, ERR.EINVAL, `${name} is not allowed in state ${ch.state}`);
    if (!fieldsOk(type, len)) return this.refuse(p, ch, ERR.EINVAL, `${name}(${type.fields.join(', ')}) cannot be ${len} bytes`);
    const msg = { tag, name, raw, len, from: ch.state, to: next, desc: describe(name, type, raw), type, via: ch.via || [] };
    const bad = this.liftFields(p, ch, msg); if (bad) return this.refuse(p, ch, bad, `a field of ${name} is refused`);
    ch.state = next; this.counters.messages++;
    return msg;
  }
  refuse(p, ch, code, why) { this.refusals.push({ proc: p.name, ep: ch.ep.name, code, why }); this.event(p, 'refuse', { ep: ch.ep.name, code, why }); return code; }
  copied(p, n) { this.counters.bytes += n; p.stats.bytes += n; }
  // Copy a lifted message into the receiver's buffer. Returns the length, or −22 if it does not fit.
  lower(r, msg, buf, cap) {
    buf >>>= 0;
    if (msg.len > cap || buf + msg.len > r.m.memory.length) return ERR.EINVAL;
    r.m.memory.set(msg.raw, buf); this.copied(r, msg.len);
    this.lowerFields(r, msg, buf);
    return msg.len;
  }
  // hooks for field types beyond i32 and bytes (Chapter 10's handles): check while lifting, translate while lowering
  liftFields(p, ch, msg) { return 0; }
  lowerFields(r, msg, buf) {}
  // A synchronous message meets a waiting receiver, or waits for one. Returns true if it was taken now.
  deliver(ch, msg, from, reply) {
    const ep = ch.ep;
    from.stats.sent++;
    if (ep.receivers.length) { this.handOver(ep.receivers.shift(), msg, from, reply, ch); return true; }
    ep.senders.push({ msg, from, reply, ch });
    this.event(from, 'block', { ep: ep.name, on: reply ? 'reply' : 'receiver', tag: msg.name });
    return false;
  }
  handOver(r, msg, from, reply, ch) {
    const n = this.lower(r, msg, r.wait.buf, r.wait.cap);
    r.replyTo = reply ? { proc: from, ch } : null; r.wait = null; r.stats.received++;
    this.event(from, 'deliver', { to: r.name, tag: msg.name, len: msg.len, desc: msg.desc, raw: Array.from(msg.raw), state: [msg.from, msg.to] });
    this.wake(r, n, 'received');
    if (!reply && from.status === 'blocked' && from.wait && from.wait.kind === 'send') { from.wait = null; this.wake(from, 0, 'taken'); }
  }
  recv(p, h, buf, cap) {
    const ch = this.handle(p, h, 'serve'); if (typeof ch === 'number') return ch;
    const ep = ch.ep;
    if (ep.queue.length) {
      const { msg, from } = ep.queue.shift();
      if (ep.senders.length) { const s = ep.senders.shift(); ep.queue.push({ msg: s.msg, from: s.from }); s.from.wait = null; this.wake(s.from, 0, 'queued'); }
      p.stats.received++;
      const n = this.lower(p, msg, buf, cap); this.event(from, 'deliver', { to: p.name, tag: msg.name, len: msg.len, desc: msg.desc, queued: true });
      p.replyTo = null; return n;
    }
    if (ep.senders.length) {
      const s = ep.senders.shift();
      p.wait = { kind: 'recv', buf, cap }; p.status = 'running';
      const n = this.lower(p, s.msg, buf, cap); p.wait = null; p.stats.received++;
      p.replyTo = s.reply ? { proc: s.from, ch: s.ch } : null;
      this.event(s.from, 'deliver', { to: p.name, tag: s.msg.name, len: s.msg.len, desc: s.msg.desc });
      if (!s.reply) { s.from.wait = null; this.wake(s.from, 0, 'taken'); }
      return n;
    }
    p.wait = { kind: 'recv', buf, cap }; ep.receivers.push(p);
    this.event(p, 'block', { ep: ep.name, on: 'recv' });
    return SUSPEND;
  }
  reply(p, ptr, len) {
    const c = p.replyTo; if (!c) return ERR.EINVAL;
    const msg = this.lift(p, c.ch, ptr, len, 'out'); if (typeof msg === 'number') return msg;
    const w = c.proc.wait, n = this.lower(c.proc, msg, w.buf, w.cap);
    p.replyTo = null; c.proc.wait = null;
    this.event(p, 'reply', { to: c.proc.name, tag: msg.name, len: msg.len, desc: msg.desc, raw: Array.from(msg.raw), state: [msg.from, msg.to] });
    this.wake(c.proc, n, 'replied');
    return 0;
  }
  // Make a blocked process runnable: its pending import call returns `value` when it next runs.
  wake(q, value, why) {
    if (q.m.status !== 'suspended') return;
    q.m.resume(value); q.status = 'ready'; this.ready.push(q);
    this.event(q, 'wake', { why, value });
  }
  event(p, kind, data) {
    if (!this.trace) return;
    const state = (q) => (q.m.status === 'suspended' || (q === this.current && q.wait) ? 'blocked' : q.status);
    this.log.push({ k: this.log.length, kind, proc: p.name, ...data, cur: this.current ? this.current.name : null, steps: this.steps(), crossings: this.crossings(),
      bytes: this.counters.bytes, switches: this.counters.switches, out: this.con.out.length, states: this.procs.map(state), queues: [...this.eps.values()].map((e) => e.queue.length) });
  }
  steps() { return this.procs.reduce((s, p) => s + p.m.counters.steps, 0); }
  crossings() { return this.procs.reduce((s, p) => s + p.m.counters.crossings, 0); }

  // The scheduler: run the first ready process until it blocks, ends or traps; count a context switch whenever the
  // processor passes to a different process. The run ends when nothing is ready.
  run() {
    while ((this.ready.length || (this.idle && this.idle(this))) && this.steps() < this.fuel) {
      const p = this.ready.shift(), prev = this.current;
      this.current = p; p.status = 'running';
      if (prev && prev !== p) { this.counters.switches++; this.event(p, 'switch', { from: prev.name }); }
      while (p.m.running) { const e = p.m.step(); if (this.probe) this.probe(p, this, e); }
      p.status = { suspended: 'blocked', done: 'done', trapped: 'trapped', 'out of fuel': 'out of fuel' }[p.m.status] || p.m.status;
      if (p.status === 'trapped') { this.event(p, 'trap', { error: p.m.trapped.message }); this.fail(p); }
      else if (p.status === 'done') this.event(p, 'exit', {});
    }
    const blocked = this.procs.filter((p) => p.status === 'blocked');
    const servers = blocked.filter((p) => p.wait && (p.wait.kind === 'recv' || p.wait.kind === 'wait') && p.handles.some((h) => h && h.role === 'serve'));
    const status = this.procs.some((p) => p.status === 'trapped') ? 'trapped' : blocked.length > servers.length ? 'deadlock' : 'done';
    return { status, output: this.con.text(), counters: { steps: this.steps(), crossings: this.crossings(), ...this.counters }, procs: this.procs, log: this.log, refusals: this.refusals };
  }
  // A server that trapped can no longer reply. Its caller, and every sender waiting on an endpoint it served, gets
  // −32 (EPIPE) instead of waiting forever, and later messages to those endpoints are refused at once.
  fail(p) {
    const victims = p.replyTo ? [p.replyTo.proc] : [];
    for (const h of p.handles) if (h && h.role === 'serve') { h.ep.dead = true; for (const s of h.ep.senders) victims.push(s.from); h.ep.senders = []; }
    for (const q of victims) { q.wait = null; this.wake(q, ERR.EPIPE, 'server failed'); }
  }
}

module.exports = { Postbox, contract, ERR, MAXMSG, makeConsole };
