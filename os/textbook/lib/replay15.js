// lib/replay15.js — observing guests, and recording and replaying them, for any kernel of Part I. Chapter 15 builds it.
//
// A kernel of Part I gives a guest nothing but its imports, so the imports are the whole of the guest's contact with
// the world. The recorder wraps every import function and logs what each call returned, and what it wrote into the
// guest's memory. The replayer gives the same module import functions that answer from the log, so the guest runs
// again, step for step, with no kernel and no devices behind it.
//
//   const { recorder, record, replay, Tape } = require('book:lib/replay15');
//   const { log } = record(bytes, imports);          // run once on the teaching machine, logging every crossing
//   replay(bytes, log)                               // → { status, steps, calls }: the same run, from the log alone
//   replay(bytes, log, { engine: 'native' })         // the same, on the browser's engine
//   const tape = new Tape(bytes, log, { every: 500 });  tape.seek(k)   // time travel to step k from a checkpoint
//
// Also: consoleClock (OS-0's console plus a clock and a read call), os1Imports (OS-1's system calls), probe (insert a probe into a WAT program),
// traceRun (watch every step from outside), sample (keep every n-th step).
const { decode, Machine } = require('book:lib/machine');
const { wat } = require('book:lib/wat');

class Divergence extends Error { constructor(msg) { super(msg); this.name = 'Divergence'; } }
const same = (a, b) => a.length === b.length && a.every((x, i) => (x | 0) === (b[i] | 0));
const takeMachine = (a) => (a.length && a[a.length - 1] instanceof Machine ? a.pop() : null);

// OS-0's console, a clock and a read call. The clock is either the host's real clock, in milliseconds, or a clock
// that advances one millisecond every `stepsPerMs` steps of the guest (only the teaching machine can provide it).
function consoleClock({ input = '', clock = 'steps', stepsPerMs = 100 } = {}) {
  let i = 0; const out = [];
  const con = { out, text: () => String.fromCharCode(...out) };
  const os = {
    putc: (c) => { out.push(c & 255); },
    getc: () => (i < input.length ? input.charCodeAt(i++) & 255 : -1),
    time: (m) => (clock === 'steps' ? Math.floor(m.counters.steps / stepsPerMs) : Math.floor(performance.now())),
    read: (fd, ptr, len, m) => {                          // read(fd, buf, n): copy-out of up to n input bytes
      if (fd !== 0) return -9;                            // EBADF
      if (ptr < 0 || len < 0 || ptr + len > m.memory.length) return -14;   // EFAULT
      const n = Math.min(len, input.length - i);
      for (let k = 0; k < n; k++) m.memory[ptr + k] = input.charCodeAt(i++) & 255;
      return n;
    },
  };
  return { imports: { os }, con };
}

// OS-1's system-call table (Chapter 3) as an import object for one process, built from its personalities the way
// OS1.spawn builds it, so that the recorder can wrap it: { imports, proc, text() } where text() is the console output.
function os1Imports({ personality = 'posix', home = '/home/ada', input = '' } = {}) {
  const { OS1, PERSONALITIES } = require('book:lib/os1');
  const os = new OS1(), P = PERSONALITIES[personality];
  const p = { os, pid: 1, personality, cwd: home, input, inPos: 0, out: [], table: P.table(home), counters: { steps: 0, crossings: 0, copied: 0 }, calls: [], memory: () => new Uint8Array(0), cur: null };
  const imports = { [P.module]: {} };
  for (const [k, c] of Object.entries(P.calls)) imports[P.module][k] = (...args) => {
    const m = takeMachine(args); p.memory = () => m.memory;
    p.cur = { name: k, args: args.map((x) => x | 0), in: null, out: null };
    return c.fn(p, ...args.map((x) => x | 0));
  };
  return { imports, proc: p, text: () => String.fromCharCode(...p.out) };
}

// ---------- recording ----------
// Wrap every function of an import object. Each call appends an entry: which import, its arguments, the step at
// which it was made, the result, and the bytes the host wrote into the guest's memory during the call.
function recorder(imports) {
  const names = [], entries = [], wrapped = {};
  for (const [mod, fns] of Object.entries(imports)) {
    wrapped[mod] = {};
    for (const [name, f] of Object.entries(fns)) {
      const i = names.length; names.push(`${mod}.${name}`);
      wrapped[mod][name] = (...a) => {
        const m = takeMachine(a), before = m ? m.memory.slice() : null;
        const r = f(...a, m);
        if (r === Machine.SUSPEND) throw new Error('the recorder does not handle imports that suspend');
        const e = { i, args: a.map((x) => x | 0), step: m ? m.counters.steps : null };
        if (r !== undefined) e.r = r | 0;
        if (before) { const w = diff(before, m.memory); if (w.length) e.w = w; }
        entries.push(e);
        return r;
      };
    }
  }
  return { imports: wrapped, names, entries };
}
// contiguous ranges of bytes that differ: [[address, [bytes…]], …]
function diff(a, b) {
  const runs = []; let k = 0;
  while (k < b.length) {
    if (a[k] === b[k]) { k++; continue; }
    const at = k, bytes = []; while (k < b.length && a[k] !== b[k]) bytes.push(b[k++]);
    runs.push([at, bytes]);
  }
  return runs;
}

// Run `entry` once on the teaching machine with recorded imports. The log's header holds what else the run
// depended on: the entry point, its arguments and the engine's limits.
function record(bytes, imports, { entry = '_start', args = [], fuel, maxDepth = 256, events = false } = {}) {
  const mod = decode(bytes), rec = recorder(imports);
  const m = new Machine(mod, rec.imports, { fuel, maxDepth });
  m.call(entry, args);
  const ev = [];
  while (m.running) { const e = m.step(); if (events) ev.push(e); }
  const log = { header: { entry, args, maxDepth, fuel, steps: m.counters.steps, crossings: m.counters.crossings, status: m.status }, names: rec.names, entries: rec.entries };
  return { machine: m, log, events: ev };
}

// The size of a log in bytes, encoded compactly: four bytes for each result, and for each contiguous range of bytes
// the host wrote, four for its address, four for its length and the bytes themselves. Which import was called, and with what
// arguments, the guest recomputes on replay; they are kept only to detect divergence.
function logSize(log) {
  let n = 0;
  for (const e of log.entries) { if (e.r !== undefined) n += 4; for (const [, b] of e.w || []) n += 8 + b.length; }
  return n;
}

// ---------- replay ----------
// Import functions that answer from the log. `cursor.at` is the next entry. A call that does not match the log, by
// import or by arguments, is a divergence: the guest is no longer doing what it did when it was recorded.
function replayImports(mod, log, cursor = { at: 0 }, { memory = null, calls = null } = {}) {
  const imports = {};
  for (const im of mod.imports) {
    const name = `${im.module}.${im.name}`;
    (imports[im.module] ??= {})[im.name] = (...a) => {
      const m = takeMachine(a), e = log.entries[cursor.at], at = m ? ` at step ${m.counters.steps}` : '';
      if (!e) throw new Divergence(`the guest calls ${name}${at}, but the log has ended`);
      if (log.names[e.i] !== name) throw new Divergence(`the guest calls ${name}${at}, but the log has ${log.names[e.i]}`);
      if (!same(e.args, a)) throw new Divergence(`the guest calls ${name}(${a.join(', ')})${at}, but the log has ${name}(${e.args.join(', ')})`);
      cursor.at++;
      if (e.w) { const mem = m ? m.memory : memory(); for (const [addr, bytes] of e.w) mem.set(bytes, addr); }
      if (calls) calls.push({ name, args: a.map((x) => x | 0), r: e.r });
      return e.r;
    };
  }
  return imports;
}

// Replay a whole run. On the teaching machine every step is executed again; on the browser's engine only the
// crossings are visible. Either way the host's devices are not used: what the guest sends out is in `calls`.
function replay(bytes, log, { engine = 'machine' } = {}) {
  const calls = [], cursor = { at: 0 }, H = log.header;
  if (engine === 'native') {
    let inst; const memory = () => new Uint8Array(inst.exports.memory.buffer);
    inst = new WebAssembly.Instance(new WebAssembly.Module(bytes), replayImports(decode(bytes), log, cursor, { memory, calls }));
    let status = 'done';
    try { inst.exports[H.entry](...H.args); } catch (e) { if (!(e instanceof WebAssembly.RuntimeError || e instanceof RangeError)) throw e; status = 'trapped'; }
    return { status, crossings: calls.length + 1, calls, consumed: cursor.at };
  }
  const mod = decode(bytes), m = new Machine(mod, replayImports(mod, log, cursor, { calls }), { fuel: H.fuel, maxDepth: H.maxDepth });
  m.call(H.entry, H.args); m.run();
  return { status: m.status, steps: m.counters.steps, crossings: m.counters.crossings, calls, consumed: cursor.at, machine: m };
}
const outputOf = (calls) => String.fromCharCode(...calls.filter((c) => c.name === 'os.putc').map((c) => c.args[0] & 255));

// ---------- time travel ----------
// A tape is a recorded run that can be positioned at any step. Replaying once from the start, it takes a
// checkpoint every `every` steps: a snapshot of the machine and the position in the log. seek(k) restores the last
// checkpoint at or before step k and replays forward to k. Its cost is the steps replayed and the bytes of linear
// memory copied back from the checkpoint.
class Tape {
  constructor(bytes, log, { every = 0 } = {}) {
    this.mod = decode(bytes); this.log = log; this.every = every; this.checkpoints = [];
    const cursor = { at: 0 }, m = new Machine(this.mod, replayImports(this.mod, log, cursor), { fuel: log.header.fuel, maxDepth: log.header.maxDepth });
    m.call(log.header.entry, log.header.args);
    this.keep(m, cursor);
    while (m.running) { m.step(); if (every && m.running && m.counters.steps % every === 0) this.keep(m, cursor); }
    this.end = m.counters.steps;
  }
  keep(m, cursor) {
    const snap = m.snapshot(); snap.memory = Uint8Array.from(m.memory);
    this.checkpoints.push({ step: m.counters.steps, snap, cursor: cursor.at });
  }
  get bytesStored() { return this.checkpoints.reduce((n, c) => n + c.snap.memory.length, 0); }
  seek(k) {
    k = Math.max(0, Math.min(k, this.end));
    let c = this.checkpoints[0]; for (const x of this.checkpoints) if (x.step <= k) c = x;
    const cursor = { at: c.cursor };
    const m = Machine.restore(this.mod, replayImports(this.mod, this.log, cursor), c.snap, { fuel: this.log.header.fuel, maxDepth: this.log.header.maxDepth });
    while (m.running && m.counters.steps < k) m.step();
    return { machine: m, cursor: cursor.at, from: c.step, cost: { steps: k - c.step, bytes: c.snap.memory.length } };
  }
}

// ---------- observing ----------
// Watching from outside: the host runs the guest and keeps every step event. The guest executes no extra instruction.
function traceRun(bytes, imports, { fuel } = {}) {
  const m = new Machine(decode(bytes), imports, { fuel });
  m.call('_start'); const events = [];
  while (m.running) events.push(m.step());
  return { machine: m, events };
}
// Sampling: of the steps of a run, keep the instruction executed at every `period`-th step.
function sample(events, period, phase = 0) { const out = []; for (let k = phase; k < events.length; k += period) out.push(events[k]); return out; }

// Watching from inside: insert a probe into a WAT program written one instruction per line, after the line that
// equals `after`. The probe calls the import trace.hit with its number. A guarded probe calls it only when the
// exported global probes_on is not zero, which the host can set while the guest runs.
function probe(src, { after, id = 1, guard = false }) {
  const lines = src.split('\n'), at = lines.findIndex((l) => l.trim() === after);
  if (at < 0) throw new Error(`no line "${after}" to probe`);
  const pad = lines[at].match(/^\s*/)[0] + '  ';
  const body = guard ? ['global.get $on', 'if', `  i32.const ${id}`, '  call $hit', 'end'] : [`i32.const ${id}`, 'call $hit'];
  lines.splice(at + 1, 0, ...body.map((x) => pad + x));
  const decl = ['  (import "trace" "hit" (func $hit (param i32)))'];
  if (guard) decl.push('  (global $on (export "probes_on") (mut i32) (i32.const 0))');
  // imports come first in a module; the global goes after the last import
  const lastImport = lines.reduce((k, l, j) => (l.trim().startsWith('(import') ? j : k), 0);
  lines.splice(lastImport + 1, 0, ...decl.slice(1));
  lines.splice(1, 0, decl[0]);
  return lines.join('\n');
}

module.exports = { consoleClock, os1Imports, recorder, record, replay, replayImports, logSize, outputOf, Tape, traceRun, sample, probe, Divergence, diff };
