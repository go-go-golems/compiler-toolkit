// lib/os8.js — OS-8 "Patchwork": services are modules behind versioned interfaces. A client reaches a service only
// through the kernel, which routes each call to the service's current instance, so the kernel can replace that
// instance while its clients keep calling. Chapter 14 builds it.
//
//   const { Patchwork, METER } = require('book:lib/os8');
//   const k = new Patchwork({ interfaces: METER, quantum: 3 });
//   k.service('meter', wat(P.meter1), { version: 1 });     // provides every interface of METER it implements
//   k.spawn('A', wat(P.clientA));                          // each import's module name is an interface version
//   k.update('meter', wat(P.meter2), { version: 2, at: 190, transfer: meter1to2 });
//   k.run();   // k.calls: every call and its reply; k.ticks: who ran at each step; k.updates: what each update did
//
// An update has two choices. When: quiesce (the default) holds new calls and waits until no call is inside the
// service; without it the kernel swaps at once and abandons the call in flight. What state the new version gets:
// 'transfer' (the default) runs a state transfer function over a snapshot of the old instance, 'raw' hands the new
// code the old bytes unchanged, and 'fresh' starts it with the memory its module declares.
const { decode, validate, Machine, LinkError } = require('book:lib/machine');

// The interfaces of Chapter 14, as a WIT file would declare them: name@version → function → [params, results].
const METER = {
  'meter@1': { add: [['i32'], ['i32']], total: [[], ['i32']], count: [[], ['i32']] },
  'meter@2': { add: [['i32'], ['i32']], total: [[], ['i32']], count: [[], ['i32']], peak: [[], ['i32']] },
};
const EINTR = -4;   // the reply to a call the kernel abandoned (Linux's "interrupted system call")

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// What stops a module from implementing an interface: each function must be exported with exactly its type.
function mismatches(mod, iface, fns) {
  const out = [];
  for (const [fn, [params, results]] of Object.entries(fns)) {
    const e = mod.exports.find((x) => x.kind === 'func' && x.name === fn);
    if (!e) { out.push(`${iface}.${fn} is not exported`); continue; }
    const t = mod.typeOfFunc(e.index);
    if (!same(t.params, params) || !same(t.results, results)) out.push(`${iface}.${fn} has type (${t.params}) → (${t.results}), not (${params}) → (${results})`);
  }
  return out;
}

// A state transfer function reads the old instance's snapshot and writes the new instance's memory, through these
// two views. Every word read or written counts four bytes copied.
function transferState(transfer, snap, machine) {
  const oldMem = Uint8Array.from(snap.memory), ov = new DataView(oldMem.buffer), nv = machine.view();
  const io = { copied: 0 };
  const from = { i32: (a) => { io.copied += 4; return ov.getInt32(a, true); }, snapshot: snap };
  const to = { i32: (a, v) => { io.copied += 4; nv.setInt32(a, v | 0, true); } };
  transfer(from, to);
  return io.copied;
}

class Patchwork {
  constructor({ interfaces = METER, quantum = 3, fuel = 100000 } = {}) {
    Object.assign(this, { interfaces, quantum, fuel });
    this.procs = []; this.services = new Map(); this.providers = new Map();
    this.calls = []; this.ticks = []; this.updates = []; this.registry = new Map(); this.generation = 0;
    this.tick = 0; this.turn = null; this.cursor = -1;
  }
  check(bytes) {                                       // decode and validate, as every OS in the book does first
    const mod = decode(bytes), v = validate(mod);
    if (!v.ok) throw new Error(`rejected: ${v.error}`);
    return mod;
  }
  provided(mod) { return Object.keys(this.interfaces).filter((i) => !mismatches(mod, i, this.interfaces[i]).length); }
  byName(n) { return this.procs.find((p) => p.name === n); }

  // a service: one instance, a queue of calls, at most one call inside it at a time
  service(name, bytes, { version = 1 } = {}) {
    const mod = this.check(bytes);
    const p = { name, kind: 'service', mod, machine: new Machine(mod, {}), version, provides: this.provided(mod), queue: [], current: null, held: false, served: 0 };
    this.procs.push(p); this.services.set(name, p);
    for (const i of p.provides) this.providers.set(i, name);
    return p;
  }

  // a client: linked when it starts (at tick `at`), against the interface versions provided at that moment
  spawn(name, bytes, { at = 0, gen = null } = {}) {
    const p = { name, kind: 'client', bytes, at, gen, status: 'waiting', machine: null, waiting: null };
    this.procs.push(p); return p;
  }
  start(p) {
    try {
      const mod = this.check(p.bytes), imports = {};
      for (const im of mod.imports) {
        const svc = this.providers.get(im.module);
        if (!svc) throw new LinkError(`no service provides ${im.module}`);
        const sig = this.interfaces[im.module][im.name], t = mod.types[im.type];
        if (!sig) throw new LinkError(`${im.module} has no function ${im.name}`);
        if (!same(t.params, sig[0]) || !same(t.results, sig[1])) throw new LinkError(`${im.module}.${im.name} is imported with the wrong type`);
        (imports[im.module] ??= {})[im.name] = (...args) => { args.pop(); this.request(p, svc, im.module, im.name, args); return Machine.SUSPEND; };
      }
      p.mod = mod; p.binds = [...new Set(mod.imports.map((i) => i.module))];
      p.machine = new Machine(mod, imports, { fuel: this.fuel });
      p.machine.call('_start'); p.status = 'running'; p.started = this.tick;
    } catch (e) { p.status = 'link error'; p.error = e.message; }
  }

  // hot code loading of programs, as Erlang does it: at most two versions of a program are loaded. A process keeps
  // the version it started with; loading a third version kills every process still running the oldest.
  load(prog, bytes) {
    this.check(bytes);
    const versions = this.registry.get(prog) || [];
    versions.unshift({ gen: ++this.generation, bytes });
    if (versions.length > 2) {
      const oldest = versions.pop();
      for (const p of this.procs) if (p.gen === oldest.gen && (p.status === 'running' || p.status === 'waiting')) this.kill(p, `version ${oldest.gen} of ${prog} was purged`);
    }
    this.registry.set(prog, versions);
    return this.generation;
  }
  launch(name, prog, opts = {}) { const v = this.registry.get(prog)[0]; return this.spawn(name, v.bytes, { ...opts, gen: v.gen }); }
  kill(p, why) {
    p.status = 'killed'; p.error = why; p.killed = this.tick;
    for (const s of this.services.values()) s.queue = s.queue.filter((c) => { if (c.from === p.name) c.status = 'dropped'; return c.from !== p.name; });
  }

  request(client, svcName, iface, fn, args) {
    const svc = this.services.get(svcName);
    const c = { id: this.calls.length + 1, from: client.name, svc: svcName, iface, fn, args, issued: this.tick, status: 'queued' };
    if (svc.held) c.held = true;
    this.calls.push(c); svc.queue.push(c); client.waiting = c;
  }
  begin(svc) {                                         // the kernel calls the service's export: one crossing
    const c = svc.queue.shift();
    Object.assign(c, { status: 'running', started: this.tick, version: svc.version });
    svc.current = c; svc.machine.stack.length = 0; svc.machine.call(c.fn, c.args);
  }
  reply(c, value, status) {
    Object.assign(c, { reply: value, replied: this.tick, status });
    const client = this.byName(c.from); client.waiting = null;
    if (client.status === 'running' && client.machine.suspended) client.machine.resume(value);
  }
  finish(svc) {
    const c = svc.current, m = svc.machine;
    svc.current = null; svc.served++;
    if (m.status === 'trapped') { svc.machine.status = 'idle'; svc.machine.frames.length = 0; this.reply(c, EINTR, 'failed'); }
    else { this.reply(c, m.result, 'done'); }
    m.stack.length = 0;
  }

  // ---------- live update ----------
  update(name, bytes, { version, at = this.tick, quiesce = true, state = 'transfer', transfer = null } = {}) {
    const u = { svc: name, mod: this.check(bytes), version, at, quiesce, using: state, transfer, state: 'scheduled' };
    this.updates.push(u); return u;
  }
  due(u) {                                             // the update's time has come
    const svc = this.services.get(u.svc);
    u.requested = this.tick;
    // versioned interfaces: the new version must implement every interface version the old one provided
    const problems = svc.provides.flatMap((i) => mismatches(u.mod, i, this.interfaces[i]));
    if (problems.length) { u.state = 'refused'; u.error = problems.join('; '); return; }
    u.heldBefore = this.calls.length;
    if (u.quiesce) { svc.held = true; u.state = 'draining'; this.tryQuiesce(u); }
    else this.swap(svc, u);
  }
  tryQuiesce(u) { const svc = this.services.get(u.svc); if (!svc.current) this.swap(svc, u); }
  swap(svc, u) {
    const snap = svc.machine.snapshot();               // the old instance as plain data
    u.snapshot = snap;
    if (svc.current) { u.lost = svc.current.id; const c = svc.current; svc.current = null; this.reply(c, EINTR, 'lost'); }
    const m = new Machine(u.mod, {});
    try {
      if (u.using === 'raw') { m.memory.set(Uint8Array.from(snap.memory).subarray(0, m.memory.length)); u.copied = snap.memory.length; }
      else if (u.using === 'fresh') u.copied = 0;
      else u.copied = transferState(u.transfer, snap, m);
    } catch (e) {                                      // a transfer function that fails leaves the old version running
      u.state = 'rolled back'; u.error = e.message; svc.held = false; u.swapped = this.tick; return;
    }
    for (const i of svc.provides) this.providers.delete(i);
    Object.assign(svc, { machine: m, mod: u.mod, version: u.version, provides: this.provided(u.mod), held: false });
    for (const i of svc.provides) this.providers.set(i, svc.name);
    u.state = 'swapped'; u.swapped = this.tick; u.drain = u.swapped - u.requested;
    u.held = this.calls.slice(u.heldBefore).filter((c) => c.svc === svc.name).length;
    u.after = Array.from(m.memory.subarray(0, 16));
  }

  // ---------- the scheduler: round-robin, `quantum` steps per turn; one tick per step ----------
  runnable(p) {
    if (p.kind === 'client') return p.status === 'running' && p.machine.running;
    return p.machine.running || (!p.current && !p.held && p.queue.length > 0);
  }
  pick() {
    if (this.turn && this.turn.left > 0 && this.runnable(this.turn.p)) return this.turn.p;
    for (let k = 1; k <= this.procs.length; k++) {
      const i = (this.cursor + k) % this.procs.length, p = this.procs[i];
      if (this.runnable(p)) { this.cursor = i; this.turn = { p, left: this.quantum }; return p; }
    }
    return null;
  }
  housekeeping() {
    for (const p of this.procs) if (p.kind === 'client' && p.status === 'waiting' && p.at <= this.tick) this.start(p);
    for (const u of this.updates) if (u.state === 'scheduled' && u.at <= this.tick) this.due(u);
    for (const u of this.updates) if (u.state === 'draining') this.tryQuiesce(u);
  }
  next() {                                             // run one step of some process; false when nothing is left
    this.housekeeping();
    let p = this.pick();
    if (!p) {                                          // idle: jump the clock to the next client or update
      const later = [...this.procs.filter((q) => q.status === 'waiting').map((q) => q.at), ...this.updates.filter((u) => u.state === 'scheduled').map((u) => u.at)];
      if (!later.length) return false;
      this.tick = Math.max(this.tick, Math.min(...later)); return true;
    }
    if (p.kind === 'service' && !p.machine.running) this.begin(p);
    const m = p.machine, e = m.step();
    this.ticks.push({ tick: this.tick, proc: p.name, kind: p.kind, version: p.version, op: e.op, pc: e.pc, func: e.func, call: p.kind === 'service' ? p.current && p.current.id : null });
    this.tick++; this.turn.left--;
    if (p.kind === 'client') {
      if (m.suspended) this.turn.left = 0;
      if (!m.running && !m.suspended) { p.status = m.status === 'done' ? 'done' : m.status; p.ended = this.tick; this.turn.left = 0; }
    } else if (!m.running) { this.finish(p); this.turn.left = 0; }
    return true;
  }
  run(limit = 100000) { let n = 0; while (n++ < limit && this.next()); return this; }
  runUntil(tick) { while (this.tick < tick && this.next()); return this; }

  // what each service holds now: its first words, for figures and checks
  words(name, n = 4) { const v = this.services.get(name).machine.view(); return Array.from({ length: n }, (_, i) => v.getInt32(4 * i, true)); }
}

module.exports = { Patchwork, METER, EINTR, mismatches, transferState };
