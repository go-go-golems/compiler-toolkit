// lib/os2.js — OS-2 "Fibers": a cooperative kernel in which a program that waits gives the processor away.
// Chapter 5 builds it.
//
//   const { os2 } = require('book:lib/os2');
//   os2([{ name: 'upper', src }, { name: 'a', src: P5.ticker('a', 3) }], { input: [[200, 'hi']], policy: 'fibers' })
//     → { output, procs, log, counters: { steps, crossings, switches, idle, busy, clock }, sched }
//
// Each process is a teaching machine (lib/machine.js). Its system calls are imports:
//   os.putc(c)        write a byte to the console
//   os.getc() → c     the next input byte; −1 when the input has ended. If no byte has arrived yet, the process waits.
//   os.yield()        give up the processor; the process goes to the back of the run queue
//   os.sleep(t)       wait until the clock has advanced t ticks
// A system call that waits returns Machine.SUSPEND: the machine stops at the call with the rest of its computation
// intact (a one-shot continuation), the kernel files the process under what it waits for, and later completes the
// call with m.resume(value). The scheduler takes processes from the front of the run queue and lets each run until it
// gives up the processor (cooperative scheduling). The clock counts ticks: one per step executed by any process, and
// when every process waits, the kernel moves it on to the next event (idle ticks).
//
// policy 'fibers' is OS-2. policy 'blocking' is the kernel without continuations, for comparison: a call that must
// wait holds the processor while the clock runs (busy ticks), yield does nothing, and processes run one after another.
//
// input: a string (all of it there at tick 0) or a list of [tick, text] arrivals; it ends after the last arrival.
const { wat } = require('book:lib/wat');
const { decode, validate, Machine } = require('book:lib/machine');
const SUSPEND = Machine.SUSPEND;

function os2(programs, { input = '', policy = 'fibers', fuel = 1000000, maxEvents = 100000 } = {}) {
  const arrivals = (typeof input === 'string' ? (input ? [[0, input]] : []) : input).map(([at, text]) => ({ at, bytes: [...text].map((c) => c.charCodeAt(0) & 255) }));
  const K = { clock: 0, runq: [], sleepers: [], waiters: [], inbuf: [], out: [], log: [], sched: [],
    counters: { steps: 0, crossings: 0, switches: 0, idle: 0, busy: 0, clock: 0 } };
  const closed = () => !arrivals.length;
  const rows = () => procs.map(({ pid, name, state, steps, wake }) => ({ pid, name, state, steps, wake }));
  const event = (kind, p, text, extra = {}) => K.log.push({ clock: K.clock, kind, pid: p ? p.pid : 0, text, rows: rows(), runq: K.runq.map((q) => q.pid),
    inbuf: K.inbuf.slice(), out: K.out.length, waiting: K.waiters.map((q) => q.pid), ...extra });
  const deliver = () => {
    while (arrivals.length && arrivals[0].at <= K.clock) { const a = arrivals.shift(); K.inbuf.push(...a.bytes); event('input', null, `input arrives: ${JSON.stringify(String.fromCharCode(...a.bytes))}`); }
    while (K.waiters.length && (K.inbuf.length || closed())) {
      const w = K.waiters.shift(); w.resumeWith = K.inbuf.length ? K.inbuf.shift() : -1; w.state = 'ready'; K.runq.push(w);
      event('wake', w, `pid ${w.pid} (${w.name}) gets ${w.resumeWith < 0 ? 'the end of input' : JSON.stringify(String.fromCharCode(w.resumeWith))} and is runnable`);
    }
  };
  const wakeSleepers = () => {
    K.sleepers.sort((a, b) => a.wake - b.wake || a.pid - b.pid);
    while (K.sleepers.length && K.sleepers[0].wake <= K.clock) { const s = K.sleepers.shift(); s.state = 'ready'; K.runq.push(s); event('wake', s, `pid ${s.pid} (${s.name}) wakes up`); }
  };
  // a process that must wait under policy 'blocking' keeps the processor while the clock runs to the next arrival
  const busyUntil = (p, t, why) => { event('busy', p, `pid ${p.pid} (${p.name}) holds the processor until tick ${t}, ${why}`, { until: t }); K.counters.busy += t - K.clock; K.clock = t; };
  const imports = (p) => ({ os: {
    putc: (c) => { K.out.push({ c: c & 255, pid: p.pid, at: K.clock }); },
    getc: () => {
      deliver();
      if (K.inbuf.length) return K.inbuf.shift();
      if (closed()) return -1;
      if (policy === 'blocking') { busyUntil(p, arrivals[0].at, 'waiting for input'); deliver(); return K.inbuf.shift(); }
      p.state = 'input'; K.waiters.push(p); event('block', p, `pid ${p.pid} (${p.name}) waits for input`);
      return SUSPEND;
    },
    yield: () => {
      if (policy === 'blocking') return;
      p.state = 'ready'; K.runq.push(p); event('yield', p, `pid ${p.pid} (${p.name}) yields`);
      return SUSPEND;
    },
    sleep: (t) => {
      if (policy === 'blocking') { busyUntil(p, K.clock + Math.max(0, t), 'sleeping'); return; }
      p.wake = K.clock + Math.max(0, t); p.state = 'sleeping'; K.sleepers.push(p); event('sleep', p, `pid ${p.pid} (${p.name}) sleeps until tick ${p.wake}`);
      return SUSPEND;
    },
  } });
  const procs = programs.map((pr, i) => {
    const src = typeof pr === 'string' ? pr : pr.src, mod = decode(wat(src)), v = validate(mod);
    if (!v.ok) throw new Error(`os2: ${pr.name} does not validate: ${v.error}`);
    return { pid: i + 1, name: pr.name || `p${i + 1}`, mod, state: 'ready', steps: 0, started: false, wake: null, resumeWith: undefined };
  });
  for (const p of procs) { p.m = new Machine(p.mod, imports(p), { fuel }); K.runq.push(p); }
  event('start', null, `${procs.length} processes in the run queue`);
  let last = null;
  for (let n = 0; n < maxEvents; n++) {
    deliver(); wakeSleepers();
    if (!K.runq.length) {
      const waiting = procs.filter((p) => p.state === 'sleeping' || p.state === 'input');
      if (!waiting.length) break;
      const next = Math.min(...K.sleepers.map((s) => s.wake), arrivals.length ? arrivals[0].at : Infinity);
      if (next === Infinity) { event('deadlock', null, 'every process waits for something that will not happen'); break; }
      K.counters.idle += next - K.clock; event('idle', null, `every process waits: the clock moves from ${K.clock} to ${next}`); K.clock = next;
      continue;
    }
    const p = K.runq.shift();
    if (last && last !== p) K.counters.switches++;                 // a context switch: another thread of control runs
    last = p; p.state = 'running'; event('run', p, `pid ${p.pid} (${p.name}) runs`);
    if (!p.started) { p.m.call('_start'); p.started = true; } else p.m.resume(p.resumeWith);
    while (p.m.running) { p.m.step(); K.clock++; p.steps++; K.sched.push(p.pid); }
    if (p.m.status !== 'suspended') { p.state = p.m.status; event('end', p, `pid ${p.pid} (${p.name}) ends: ${p.m.status}${p.m.trapped ? ' (' + p.m.trapped.message + ')' : ''}`); }
  }
  for (const p of procs) { K.counters.steps += p.m.counters.steps; K.counters.crossings += p.m.counters.crossings; p.output = String.fromCharCode(...K.out.filter((o) => o.pid === p.pid).map((o) => o.c)); p.end = [...K.log].reverse().find((e) => e.kind === 'end' && e.pid === p.pid)?.clock ?? null; }
  K.counters.clock = K.clock;
  event('done', null, 'every process has ended');
  return { output: String.fromCharCode(...K.out.map((o) => o.c)), out: K.out, procs, log: K.log, counters: K.counters, sched: K.sched };
}

module.exports = { os2 };
