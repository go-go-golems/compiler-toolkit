// lib/os12.js — OS-12 "Tenant": a multi-tenant serverless runtime on the teaching machine. Chapter 21 builds it.
//
// Many tenants deploy one function each (a module with an optional `init` and a `handle` export). Requests arrive
// over time. The runtime admits each one against its tenant's fuel budget, gives it an instance (a new one, from the
// module or from a pre-initialized snapshot, or an idle one kept warm), runs the active requests round-robin in
// quanta of steps on one processor, and reclaims instances that stay idle too long.
//
//   const { OS12, preinit, workload } = require('book:lib/os12');
//   const os = new OS12({ start: 'snapshot', keepAlive: 20000, reset: true, quantum: 1000, capacity: 6 });
//   os.deploy('ada', { src, rate: 0.5, burst: 150000, cap: 60000 });
//   for (const r of workload()) os.submit(r);
//   const rep = os.run();   // { requests, events, series, tenants, clock, counters }
//
// The clock counts steps: it advances by one for every instruction any instance executes, and jumps over idle time.
// Costs are the book's three units: steps, crossings, and bytes copied into an instance's linear memory (the data
// segments when it is created, and the bytes restored when a used instance is reset).
const { wat } = require('book:lib/wat');
const { decode, validate, Machine } = require('book:lib/machine');

/* ---------- pre-initialization: a snapshot written back as a module ---------- */
// The non-zero byte runs of a memory, merged across gaps of fewer than `gap` zero bytes: what a data segment must hold.
function runs(mem, gap = 16) {
  const out = []; let i = 0;
  while (i < mem.length) {
    if (!mem[i]) { i++; continue; }
    let j = i, z = 0;
    for (let k = i; k < mem.length && z < gap; k++) { if (mem[k]) { j = k + 1; z = 0; } else z++; }
    out.push({ at: i, bytes: mem.slice(i, j) }); i = j;
  }
  return out;
}
const wstr = (bytes) => Array.from(bytes, (b) => (b >= 32 && b < 127 && b !== 34 && b !== 92 ? String.fromCharCode(b) : '\\' + b.toString(16).padStart(2, '0'))).join('');

// Run `init` once on the teaching machine, then emit the module's source again with the memory and globals init
// left behind as its initial state, and without the init export. Init may not call imports: there is no request yet.
function preinit(src, { fuel = 1000000 } = {}) {
  const mod = decode(wat(src));
  if (!mod.exports.some((e) => e.name === 'init')) { const mem = new Machine(mod, stubs(mod)).memory; return { src, steps: 0, image: mem.slice(), segments: runs(mem) }; }
  const m = new Machine(mod, stubs(mod), { fuel });
  m.call('init'); m.run();
  if (m.status !== 'done') throw new Error(`preinit: init ended with status ${m.status}${m.trapped ? ': ' + m.trapped.message : ''}`);
  const segs = runs(m.memory);
  let g = 0, out = src.replace(/^\s*\(data .*\)\s*\n/gm, '')
    .replace(/(\(memory[^\n]*\n)/, (all) => all + segs.map((s) => `  (data (i32.const ${s.at}) "${wstr(s.bytes)}")\n`).join(''))
    .replace(/ \(export "init"\)/, '')
    .replace(/(\(global \$\w+ \(mut i32\) \(i32\.const )(-?\w+)\)/g, (all, a) => `${a}${m.globals[g++]})`);
  return { src: out, steps: m.counters.steps, image: m.memory.slice(), segments: segs };
}
function stubs(mod) { const o = {}; for (const im of mod.imports) (o[im.module] ||= {})[im.name] = () => { throw new Error(`init called ${im.module}.${im.name}`); }; return o; }
const dataBytes = (mod) => mod.datas.reduce((n, d) => n + d.bytes.length, 0);

/* ---------- the runtime ---------- */
class OS12 {
  constructor(opts = {}) {
    this.opts = { start: 'snapshot', keepAlive: 20000, reset: true, quantum: 1000, capacity: 6, ...opts };
    this.tenants = {}; this.arrivals = []; this.nextInst = 1;
  }
  // A tenant deploys a function. The runtime decodes and validates it once, and pre-initializes it once.
  deploy(name, { src, rate = 0.5, burst = 150000, cap = 60000 }) {
    const mod = decode(wat(src)), v = validate(mod);
    if (!v.ok) throw new Error(`${name}: ${v.error}`);
    const pre = preinit(src), snap = decode(wat(pre.src));
    this.tenants[name] = { name, mod, snap, image: pre.image, initSteps: pre.steps, hasInit: mod.exports.some((e) => e.name === 'init'),
      rate, burst, cap, tokens: burst, at: 0, used: 0, admitted: 0, rejected: 0 };
    return this.tenants[name];
  }
  submit(req) { this.arrivals.push({ id: this.arrivals.length, ...req }); }

  // the token bucket: a tenant's fuel budget refills at `rate` steps per step of the clock, up to `burst`
  refill(t, now) { t.tokens = Math.min(t.burst, t.tokens + t.rate * (now - t.at)); t.at = now; }

  // a new instance of the tenant's function, made from the module (cold) or from its pre-initialized snapshot
  create(t, kind) {
    const inst = { id: this.nextInst++, tenant: t.name, kind, dirty: new Set(), state: 'busy', served: 0, idleSince: 0, req: null };
    const io = { os: { getc: () => inst.req.getc(), putc: (c) => inst.req.putc(c) } };
    const mod = kind === 'snapshot' ? t.snap : t.mod;
    inst.m = new Machine(mod, io);
    inst.bytes = dataBytes(mod);               // the engine copies the data segments into the new memory
    this.pool.push(inst);
    return inst;
  }
  // put a used instance back: reset it to the snapshot (restore every byte the request wrote) or keep it as it is
  release(inst, r) {
    const ok = r.status === 'ok';
    if (!ok || this.opts.keepAlive <= 0) { this.destroy(inst, ok ? 'done' : 'broken'); return; }
    if (this.opts.reset) {
      const img = this.tenants[inst.tenant].image;
      for (const a of inst.dirty) inst.m.memory[a] = img[a];
      r.bytes += inst.dirty.size; inst.dirty.clear();
    }
    inst.state = 'idle'; inst.idleSince = this.clock; inst.req = null;
  }
  destroy(inst, why) {
    this.pool.splice(this.pool.indexOf(inst), 1);
    if (why === 'expired') this.idleTime += this.opts.keepAlive; else if (why === 'evicted') this.idleTime += this.clock - inst.idleSince;
    this.log(why === 'expired' ? inst.idleSince + this.opts.keepAlive : this.clock, why === 'expired' ? 'reclaim' : why === 'evicted' ? 'evict' : 'free', inst.tenant, null, inst.id);
  }
  log(t, kind, tenant, req, inst) { this.events.push({ t, kind, tenant, req, inst }); }
  sample() {
    const tok = {}; for (const t of Object.values(this.tenants)) { this.refill(t, this.clock); tok[t.name] = Math.round(t.tokens); }
    this.series.push({ t: this.clock, busy: this.pool.filter((i) => i.state === 'busy').length, idle: this.pool.filter((i) => i.state === 'idle').length, tokens: tok });
  }

  // admission control: a request is admitted only if its tenant can pay for the most it may use (its cap)
  admit(a) {
    const t = this.tenants[a.tenant]; this.refill(t, a.at);
    const r = { id: a.id, tenant: a.tenant, at: a.at, input: a.input, status: 'queued', start: null, steps: 0, initSteps: 0, crossings: 0, bytes: 0, out: [], cap: t.cap };
    this.requests.push(r);
    if (t.tokens < t.cap) { r.status = 'rejected'; r.end = a.at; t.rejected++; this.log(a.at, 'reject', t.name, r.id); return; }
    t.tokens -= t.cap; t.admitted++;
    this.queue.push(r); this.log(a.at, 'admit', t.name, r.id);
  }
  // give a queued request an instance: an idle one of its function, else a new one, evicting the oldest idle instance
  // of another function if the pool is full; if every instance is busy the request waits
  dispatch(r) {
    const t = this.tenants[r.tenant], O = this.opts;
    let inst = O.keepAlive > 0 ? this.pool.find((i) => i.state === 'idle' && i.tenant === r.tenant) : null;
    if (inst) { inst.state = 'busy'; r.start = 'warm'; this.idleTime += this.clock - inst.idleSince; }
    else {
      if (this.pool.length >= O.capacity) {
        const idle = this.pool.filter((i) => i.state === 'idle').sort((a, b) => a.idleSince - b.idleSince)[0];
        if (!idle) return false;
        this.destroy(idle, 'evicted');
      }
      inst = this.create(t, O.start); r.start = O.start; r.bytes += inst.bytes;
    }
    inst.req = r; inst.served++; r.inst = inst.id; r.dispatched = this.clock;
    let i = 0; const input = r.input;
    r.getc = () => (i < input.length ? input.charCodeAt(i++) & 255 : -1);
    r.putc = (c) => { r.out.push(c & 255); };
    r.c0 = inst.m.counters.crossings;
    if (r.start === 'cold' && t.hasInit) { r.phase = 'init'; inst.m.call('init'); } else { r.phase = 'handle'; inst.m.call('handle'); }
    this.active.push({ r, inst });
    this.log(this.clock, r.start, r.tenant, r.id, inst.id);
    return true;
  }
  // run one active request for at most `n` steps; returns the steps it ran
  slice({ r, inst }, n) {
    const m = inst.m; let k = 0;
    while (k < n) {
      if (!m.running) {
        if (m.status === 'done' && r.phase === 'init') { r.phase = 'handle'; r.initSteps = r.steps; inst.dirty.clear(); m.call('handle'); continue; }
        break;
      }
      if (r.steps >= r.cap) break;
      const e = m.step(); k++; r.steps++;
      if (e.mem && e.mem.kind === 'store') for (let a = e.mem.at; a < e.mem.at + e.mem.width; a++) inst.dirty.add(a);
      if (this.opts.onStep) this.opts.onStep(e, inst, r);   // an observer sees every step (the sketches use it)
    }
    return k;
  }
  finished({ r, inst }) {
    const m = inst.m;
    if (m.running && r.steps < r.cap) return false;
    r.status = m.status === 'done' && r.phase === 'handle' ? 'ok' : m.status === 'trapped' ? 'trapped' : 'out of fuel';
    r.crossings = m.counters.crossings - r.c0; r.end = this.clock; r.latency = r.end - r.at;
    r.output = String.fromCharCode(...r.out);
    const t = this.tenants[r.tenant]; this.refill(t, this.clock); t.tokens = Math.min(t.burst, t.tokens + r.cap - r.steps); t.used += r.steps;
    this.log(this.clock, r.status === 'ok' ? 'done' : r.status, r.tenant, r.id, inst.id);
    if (this.opts.onDone) this.opts.onDone(r, inst);       // an observer sees the instance before it is reset
    this.release(inst, r);
    return true;
  }

  run({ until = Infinity } = {}) {
    const O = this.opts;
    this.clock = 0; this.pool = []; this.queue = []; this.active = []; this.requests = []; this.events = []; this.series = []; this.idleTime = 0;
    const todo = this.arrivals.slice().sort((a, b) => a.at - b.at || a.id - b.id);
    let next = 0, rr = 0;
    const expire = (now) => { for (const i of this.pool.filter((x) => x.state === 'idle' && x.idleSince + O.keepAlive <= now)) this.destroy(i, 'expired'); };
    this.sample();
    while (this.clock < until) {
      while (next < todo.length && todo[next].at <= this.clock) this.admit(todo[next++]);
      expire(this.clock);
      this.queue = this.queue.filter((r) => !this.dispatch(r));
      if (!this.active.length) {
        if (next >= todo.length && !this.queue.length) break;
        const idle = this.pool.filter((x) => x.state === 'idle').map((x) => x.idleSince + O.keepAlive);
        const t = Math.min(next < todo.length ? todo[next].at : Infinity, ...idle);
        if (t === Infinity) break;
        expire(t); this.clock = Math.max(this.clock, t); this.sample(); continue;
      }
      // round-robin: the next active request runs one quantum
      rr %= this.active.length;
      const a = this.active[rr];
      this.clock += this.slice(a, O.quantum);
      if (this.finished(a)) this.active.splice(rr, 1); else rr++;
      this.sample();
    }
    for (const i of this.pool.slice()) if (i.state === 'idle') this.destroy(i, 'expired');   // the last idle instances expire
    const counters = { steps: 0, crossings: 0, bytes: 0 };
    for (const r of this.requests) { counters.steps += r.steps; counters.crossings += r.crossings; counters.bytes += r.bytes; }
    return { requests: this.requests, events: this.events, series: this.series, tenants: this.tenants, clock: this.clock, counters, idleTime: this.idleTime };
  }
}

/* ---------- the chapter's workload ---------- */
// A seeded random generator (mulberry32), so that every run of the workload is the same.
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// Three tenants over 400,000 steps: ada sends checksum requests in three bursts, bob sends greetings at a steady
// rate, and eve sends batch jobs, some of them too large for the per-request cap.
function workload({ seed = 21, scale = 1 } = {}) {
  const R = rng(seed), out = [], word = (n) => Array.from({ length: n }, () => 'abcdefghijklmnopqrstuvwxyz'[Math.floor(R() * 26)]).join('');
  for (const b of [0, 150000, 300000]) { let t = b; for (let k = 0; k < Math.round(10 * scale); k++) { t += Math.floor(R() * 3000); out.push({ at: t, tenant: 'ada', input: word(8 + Math.floor(R() * 40)) }); } }
  for (let t = 4000; t < 400000; t += 15000 + Math.floor(R() * 10000)) out.push({ at: t, tenant: 'bob', input: word(3 + Math.floor(R() * 12)) });
  let k = 0; for (let t = 20000; t < 400000; t += 10000 + Math.floor(R() * 20000), k++) out.push({ at: t, tenant: 'eve', input: String(k >= 6 && k < 9 ? 20000 : 200 + Math.floor(R() * 1500)) });
  return out.sort((a, b) => a.at - b.at);
}
const TENANTS = { ada: { fn: 'crc', rate: 0.3, burst: 200000, cap: 60000 }, bob: { fn: 'greet', rate: 0.1, burst: 20000, cap: 5000 }, eve: { fn: 'work', rate: 0.25, burst: 60000, cap: 20000 } };
// The chapter's standard setup: the three tenants deployed on one OS-12 with the given options, the workload submitted.
function demo(opts = {}, wopts = {}) {
  const P = require('book:lib/programs-21');
  const os = new OS12(opts);
  for (const [name, t] of Object.entries(TENANTS)) os.deploy(name, { src: P[t.fn], rate: t.rate, burst: t.burst, cap: t.cap });
  for (const r of workload(wopts)) os.submit(r);
  return os;
}

module.exports = { OS12, preinit, runs, workload, demo, TENANTS, rng };
