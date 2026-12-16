// lib/os3.js — OS-3 "Fuel": a preemptive kernel. Every process is a WebAssembly instance on the teaching machine. The
// kernel gives the chosen process a time slice measured in steps (the machine's fuel), takes the processor back when
// the fuel runs out, and asks a scheduling policy which process runs next. A policy is either built into the kernel
// (round-robin, priority, MLFQ, lottery, stride) or a small Wasm module that the kernel validates, loads and calls;
// a watchdog unloads a loaded policy that runs out of fuel, traps, makes an invalid choice or starves a process, and
// the kernel falls back to round-robin. Chapter 6 builds it.
//
//   const k = new OS3({ policy: 'rr' | 'priority' | 'mlfq' | 'lottery' | 'stride' | <policy module bytes>, quantum: 50 });
//   k.spawn('A', bytes, { arrive: 0, weight: 100 });
//   const r = k.run(20000);   // { slices, decisions, events, procs, now, kernelSteps }
//   metrics(r)                // turnaround, response, shares
//
// Guest imports: os.putc(c), os.getc() → c, os.yield(), os.sleep(steps), and os.preempt() → fuel for programs that
// the fuel pass (lib/meter-06.js) has instrumented. The clock counts steps: guest steps, plus the steps a loaded
// policy spends choosing.
const { decode, validate, Machine } = require('book:lib/machine');
const { makeConsole } = require('book:lib/os0');

// A seeded generator of 31-bit numbers (mulberry32), so that every lottery is reproducible.
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) & 0x7fffffff; };
}

/* ---------- built-in policies: pick(queue, r, kernel) → index into the run queue; slice(p) → steps ---------- */
const BUILTIN = {
  rr: () => ({ name: 'round-robin', pick: () => 0 }),
  priority: () => ({ name: 'priority', pick: (q) => q.reduce((b, p, i) => (p.weight > q[b].weight ? i : b), 0) }),
  lottery: () => ({ name: 'lottery', pick: (q, r) => {
    const total = q.reduce((s, p) => s + p.weight, 0); let t = r % total;
    for (let i = 0; i < q.length; i++) { t -= q[i].weight; if (t < 0) return i; } return q.length - 1;
  } }),
  stride: () => ({ name: 'stride', pick: (q) => {
    let best = 0, min = Infinity;
    q.forEach((p, i) => { const pass = Math.floor((p.run * 1024) / p.weight); if (pass < min) { min = pass; best = i; } });
    return best;
  } }),
  // Multilevel feedback queue: OSTEP's five rules. Level 0 is the highest; level k has a quantum of q·2^k; a process
  // that has used its allotment (two quanta) at a level moves down one; every `boost` steps all return to level 0.
  mlfq: ({ quantum, levels = 3, boost = 2000 }) => {
    let lastBoost = 0;
    const qu = (lv) => quantum * 2 ** lv, allot = (lv) => 2 * qu(lv);
    return {
      name: 'MLFQ',
      pick(q, r, k) {
        if (k.now - lastBoost >= boost) { for (const p of k.procs) { p.level = 0; p.used = 0; } lastBoost = k.now - ((k.now - lastBoost) % boost); }
        for (const p of q) if (p.level === undefined) { p.level = 0; p.used = 0; }                 // rule 3: new processes start at the top
        return q.reduce((b, p, i) => (p.level < q[b].level ? i : b), 0);                            // rules 1 and 2
      },
      slice: (p) => qu(p.level),
      account(p, used) { p.used += used; if (p.used >= allot(p.level)) { p.level = Math.min(levels - 1, p.level + 1); p.used = 0; } },   // rule 4
    };
  },
};

/* ---------- loaded policies: a validated Wasm module with no imports, exporting memory, pick and maybe slice ---------- */
function checkPolicy(bytes) {
  let mod;
  try { mod = decode(bytes); } catch (e) { return { ok: false, error: e.message }; }
  const v = validate(mod);
  if (!v.ok) return { ok: false, error: `invalid module: ${v.error}` };
  if (mod.imports.length) return { ok: false, error: `a policy may import nothing; this one imports ${mod.imports.map((i) => i.module + '.' + i.name).join(', ')}` };
  const fn = (name) => { const e = mod.exports.find((x) => x.kind === 'func' && x.name === name); return e && mod.typeOfFunc(e.index); };
  const sig = (t) => t && `(${t.params.join(',')})→(${t.results.join(',')})`;
  if (!mod.exports.some((x) => x.kind === 'memory')) return { ok: false, error: 'a policy must export its memory' };
  if (sig(fn('pick')) !== '(i32,i32)→(i32)') return { ok: false, error: 'a policy must export pick(n, r) → index' };
  if (fn('slice') && sig(fn('slice')) !== '(i32)→(i32)') return { ok: false, error: 'slice must be slice(weight) → steps' };
  return { ok: true, mod, hasSlice: !!fn('slice') };
}

class OS3 {
  constructor({ policy = 'rr', quantum = 50, timeout = 2000, policyFuel = 1000, maxSlice = 1000, seed = 1, watchdog = true, boost = 2000, charge = true, checks = 10, name = 'loaded' } = {}) {
    Object.assign(this, { quantum, timeout, policyFuel, maxSlice, watchdog, boost, charge, checks });
    this.rand = rng(seed); this.procs = []; this.queue = []; this.now = 0; this.kernelSteps = 0;
    this.slices = []; this.decisions = []; this.events = [];
    this.fallback = BUILTIN.rr();
    this.policy = typeof policy === 'string' ? (BUILTIN[policy] || BUILTIN.rr)({ quantum, boost }) : this.load(policy, name);
  }
  // Validate a policy module and instantiate it on the teaching machine. A module that fails is never called.
  load(bytes, name = 'loaded') {
    const c = checkPolicy(bytes);
    if (!c.ok) { this.events.push({ t: this.now, kind: 'rejected', reason: c.error }); return this.fallback; }
    const m = new Machine(c.mod, {});
    this.events.push({ t: this.now, kind: 'load', policy: name });
    return { name, wasm: m, hasSlice: c.hasSlice };
  }
  spawn(name, bytes, { arrive = 0, weight = 100, input = '' } = {}) {
    const p = { pid: this.procs.length + 1, name, weight, arrive, state: 'new', con: makeConsole(input), run: 0, first: null, finish: null,
      readyAt: arrive, wakeAt: null, responses: [], slices: 0, error: null };
    const k = this;
    const os = {
      putc: (c) => p.con.putc(c), getc: () => p.con.getc(),
      yield: () => { p.why = 'yield'; return Machine.SUSPEND; },
      sleep: (t) => { p.why = 'sleep'; p.nap = t >>> 0; return Machine.SUSPEND; },
      preempt: () => { p.why = 'preempt'; return Machine.SUSPEND; },
    };
    p.m = new Machine(decode(bytes), { os });
    p.pending = true;                                    // not yet arrived
    this.procs.push(p);
    return p.pid;
  }
  // processes whose arrival or wake-up time has come join the run queue, in the order of those times
  admit() {
    const due = this.procs.filter((p) => (p.pending && p.arrive <= this.now) || (p.state === 'sleeping' && p.wakeAt <= this.now));
    due.sort((a, b) => (a.pending ? a.arrive : a.wakeAt) - (b.pending ? b.arrive : b.wakeAt) || a.pid - b.pid);
    for (const p of due) {
      p.readyAt = p.pending ? p.arrive : p.wakeAt; p.pending = false;
      p.waking = true; p.state = p.state === 'sleeping' ? 'ready' : 'new-ready';
      this.queue.push(p);
    }
  }
  // Ask the policy. A loaded policy runs on the teaching machine with a fuel limit, and the watchdog checks the answer.
  choose() {
    const q = this.queue, r = this.rand(), pol = this.policy;
    if (!pol.wasm) { const i = pol.pick(q, r, this); return { i, slice: pol.slice ? pol.slice(q[i]) : this.quantum, steps: 0 }; }
    const m = pol.wasm, mem = m.view();
    q.forEach((p, j) => { mem.setInt32(16 * j, p.pid, true); mem.setInt32(16 * j + 4, p.weight, true); mem.setInt32(16 * j + 8, p.run, true); mem.setInt32(16 * j + 12, this.now - p.readyAt, true); });
    const s0 = m.counters.steps;
    const call = (name, args) => {
      m.call(name, args); m.refuel(this.policyFuel); m.run();
      if (m.status === 'out of fuel') return { fail: `out of fuel: ${name} ran ${this.policyFuel} steps without returning` };
      if (m.status === 'trapped') return { fail: `trapped in ${name}: ${m.trapped.message}` };
      return { value: m.result };
    };
    const a = call('pick', [q.length, r]);
    if (a.fail) return { fail: a.fail, steps: m.counters.steps - s0 };
    if (!(a.value >= 0 && a.value < q.length)) return { fail: `invalid choice: pick returned ${a.value} with ${q.length} runnable`, steps: m.counters.steps - s0 };
    let slice = this.quantum;
    if (pol.hasSlice) {
      const b = call('slice', [q[a.value].weight]);
      if (b.fail) return { fail: b.fail, steps: m.counters.steps - s0 };
      if (!(b.value >= 1 && b.value <= this.maxSlice)) return { fail: `invalid slice: ${b.value} steps is outside 1…${this.maxSlice}`, steps: m.counters.steps - s0 };
      slice = b.value;
    }
    return { i: a.value, slice, steps: m.counters.steps - s0 };
  }
  unload(reason) {
    this.events.push({ t: this.now, kind: 'unload', policy: this.policy.name, reason });
    this.policy = this.fallback;
  }
  // One scheduling decision and one slice. Returns false when there is nothing left to run.
  tick(limit) {
    this.admit();
    if (!this.queue.length) {
      const next = this.nextEvent();
      if (!isFinite(next) || next >= limit) return false;
      this.slices.push({ pid: 0, start: this.now, end: next, why: 'idle' });
      this.now = next; return true;
    }
    // the watchdog: a loaded policy that fails, or whose choice leaves a process waiting past the timeout, is unloaded
    let c = this.choose(), refused = null;
    const spent = c.steps, loaded = !!this.policy.wasm;
    if (this.charge) this.now += spent;                  // the policy's steps are the kernel's time, on the same processor
    this.kernelSteps += spent;
    if (c.fail) { refused = { reason: c.fail }; this.unload(c.fail); c = this.choose(); }
    else if (loaded && this.watchdog) {
      const starved = this.queue.find((p, j) => j !== c.i && this.now - p.readyAt > this.timeout);
      if (starved) { refused = { pid: this.queue[c.i].pid, reason: `starvation: ${starved.name} has waited ${this.now - starved.readyAt} steps` }; this.unload(refused.reason); c = this.choose(); }
    }
    if (this.now >= limit) return false;                 // the choosing took the clock to the end of the run
    const table = this.queue.map((x) => ({ pid: x.pid, weight: x.weight, run: x.run, wait: this.now - x.readyAt, level: x.level })), order = table.map((x) => x.pid), wait = Math.max(...this.queue.map((x) => this.now - x.readyAt)), p = this.queue.splice(c.i, 1)[0];
    // A slice ends at its length or at the next arrival or wake-up, whichever comes first: an event lets the policy
    // decide again, as a device interrupt does on real hardware. If the policy then picks the same process, it gets
    // the rest of its slice.
    const slice = p === this.cut && p.left > 0 ? p.left : c.slice, next = this.nextEvent();
    const budget = Math.min(slice, next - this.now, limit - this.now);
    this.decisions.push({ t: this.now, queue: order, table, pid: p.pid, slice, policy: this.policy.name, steps: spent, wait, refused });
    // run it
    if (p.first === null) p.first = this.now;
    if (p.waking) { p.responses.push(this.now - p.readyAt); p.waking = false; this.decisions[this.decisions.length - 1].response = this.now - p.readyAt; }
    const m = p.m, before = m.counters.steps, start = this.now;
    if (p.state === 'new-ready') m.call('_start');
    else if (m.status === 'suspended') m.resume(p.why === 'preempt' ? this.checks : 0);   // os.preempt returns the next slice's checks
    p.state = 'running'; p.why = null; this.cut = null;
    m.refuel(budget); m.run();
    const used = m.counters.steps - before;
    this.now += used; p.run += used; p.slices++;
    if (this.policy.account) this.policy.account(p, used);
    let why;
    if (m.status === 'done') { why = 'done'; p.state = 'done'; p.finish = this.now; }
    else if (m.status === 'trapped') { why = 'trap'; p.state = 'trapped'; p.finish = this.now; p.error = m.trapped.message; }
    else if (m.status === 'out of fuel' && this.now >= limit) { why = 'limit'; p.state = 'ready'; p.readyAt = this.now; this.queue.unshift(p); }
    else if (m.status === 'out of fuel' && used < slice) { why = 'event'; p.state = 'ready'; p.readyAt = this.now; p.left = slice - used; this.cut = p; this.queue.unshift(p); }
    else if (m.status === 'out of fuel') { why = 'quantum'; p.state = 'ready'; p.readyAt = this.now; this.queue.push(p); }
    else if (p.why === 'sleep') { why = 'sleep'; p.state = 'sleeping'; p.wakeAt = this.now + p.nap; }
    else { why = p.why; p.state = 'ready'; p.readyAt = this.now; this.queue.push(p); }   // yield, preempt
    this.slices.push({ pid: p.pid, start, end: this.now, why, policy: this.policy.name });
    return true;
  }
  nextEvent() { return Math.min(Infinity, ...this.procs.filter((p) => p.pending || p.state === 'sleeping').map((p) => (p.pending ? p.arrive : p.wakeAt))); }
  run(limit = 100000) {
    while (this.now < limit && this.tick(limit)) {}
    return this.result();
  }
  result() {
    return { now: this.now, kernelSteps: this.kernelSteps, slices: this.slices, decisions: this.decisions, events: this.events,
      procs: this.procs.map((p) => ({ pid: p.pid, name: p.name, weight: p.weight, arrive: p.arrive, state: p.state, first: p.first, finish: p.finish,
        run: p.run, slices: p.slices, responses: p.responses.slice(), output: p.con.text(), error: p.error })) };
  }
}

// The metrics of §6.4 for a finished run. Turnaround: finish − arrival, for processes that finished. Response: from
// becoming runnable (arrival or wake-up) to running, averaged over every such event. Share: steps run in [t0, t1).
function metrics(r) {
  const done = r.procs.filter((p) => p.finish !== null && p.state === 'done');
  const turn = Object.fromEntries(done.map((p) => [p.name, p.finish - p.arrive]));
  const resp = Object.fromEntries(r.procs.map((p) => [p.name, p.responses.length ? p.responses.reduce((a, b) => a + b, 0) / p.responses.length : null]));
  const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  return { turnaround: turn, response: resp, meanTurnaround: mean(Object.values(turn)), meanResponse: mean(r.procs.flatMap((p) => p.responses)),
    maxResponse: Math.max(0, ...r.procs.flatMap((p) => p.responses)) };
}
function share(r, pid, t0, t1) {
  let s = 0; for (const x of r.slices) if (x.pid === pid) s += Math.max(0, Math.min(t1, x.end) - Math.max(t0, x.start)); return s;
}
module.exports = { OS3, BUILTIN, checkPolicy, metrics, share, rng };
