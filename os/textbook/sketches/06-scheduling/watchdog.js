// watchdog.js — OS-3 with a loaded scheduling policy: a WebAssembly module that the kernel validates and then calls
// at every decision, with a watchdog that unloads it when it runs out of fuel, traps, answers out of range or lets a
// runnable process wait past the timeout. Choose `policy: edit` and change EDIT below (Edit source) to write your own.
const D = require('book:lib/draw');
const { wat } = require('book:lib/wat');
const Q = require('book:lib/programs-06');
const X6 = require('book:lib/sched-06');
const { OS3 } = require('book:lib/os3');
const C = D.C;

// Your policy. The table of runnable processes is at address 0, 16 bytes each, head of the run queue first:
// pid (offset 0), weight (4), steps run (8), steps waited (12). Return an index 0…n−1. This one picks the process that
// has run least, which is stride scheduling with every weight equal.
const EDIT = `(module
  (memory (export "memory") 1)
  (func $pick (export "pick") (param $n i32) (param $r i32) (result i32) (local $i i32) (local $best i32)
    i32.const 1
    local.set $i
    block $done
      loop $scan
        local.get $i
        local.get $n
        i32.ge_u
        br_if $done
        local.get $i
        i32.const 16
        i32.mul
        i32.load offset=8
        local.get $best
        i32.const 16
        i32.mul
        i32.load offset=8
        i32.lt_u
        if
          local.get $i
          local.set $best
        end
        local.get $i
        i32.const 1
        i32.add
        local.set $i
        br $scan
      end
    end
    local.get $best))`;

exports.meta = {
  title: 'Policy and watchdog',
  chapter: '6',
  about: 'OS-3 loads a scheduling policy as a Wasm module, calls it at every decision, and unloads it when the watchdog sees it misbehave.',
  size: [640, 420],
  params: {
    policy: { value: 'priority', options: ['priority', 'lottery', 'stride', 'weighted', 'forever', 'beyond', 'edit'] },
    workload: { value: 'hogged', options: ['mixed', 'hogged'] },
    quantum: { value: 50, min: 10, max: 200, step: 10, label: 'quantum (steps)' },
    timeout: { value: 1000, min: 200, max: 3000, step: 100, label: 'watchdog timeout (steps of waiting)' },
    fuel: { value: 1000, min: 20, max: 2000, step: 10, label: 'policy fuel per call (steps)' },
    step: { value: -1, min: -1, max: 200, step: 1, label: 'decision (−1 plays)' },
    rate: { value: 4, min: 1, max: 20, step: 1, label: 'decisions per second' },
  },
};

exports.setup = ({ params }) => {
  let bytes, error = null;
  try { bytes = wat(params.policy === 'edit' ? EDIT : Q[params.policy]); } catch (e) { error = `assembler: ${e.message}`; }
  const k = new OS3({ policy: bytes || new Uint8Array(0), quantum: params.quantum, timeout: params.timeout, policyFuel: params.fuel });
  X6.load(k, params.workload === 'hogged' ? X6.HOGGED : X6.WORKLOAD);
  const r = k.run(params.workload === 'hogged' ? 4000 : 10000);
  const rejected = r.events.find((e) => e.kind === 'rejected');
  return { r, error: error || (rejected && rejected.reason), unload: r.events.find((e) => e.kind === 'unload') };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S, params } = env, r = S.r, N = r.decisions.length;
  // decision 0 shows the whole run and its outcome; decision k shows the run up to the k-th decision
  const k = D.stepAt(env, N, params.rate), dec = k > 0 ? r.decisions[k - 1] : null, t = dec ? dec.t : r.now;
  D.clear(ctx, w, h);
  D.text(ctx, `OS-3 · policy: ${params.policy}`, 12, 20, { bold: true, size: 13 });
  D.text(ctx, dec ? `decision ${k} of ${N} · step ${t}` : `${N} decisions · ${r.now} steps`, w - 12, 20, { align: 'right', bold: true });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  // Gantt: the policy row (steps spent choosing) and one row per process, up to the current decision
  const T = r.now, x0 = 78, gw = w - x0 - 12, X = (s) => x0 + (s / T) * gw;
  const rows = [{ name: 'policy', pid: -1 }, ...r.procs.map((p) => ({ name: `${p.name} w${p.weight}`, pid: p.pid }))];
  rows.forEach((row, j) => {
    const y = 40 + j * 20;
    D.text(ctx, row.name, 12, y + 12, { size: 10.5, color: row.pid < 0 ? C.mut : C.ink, bold: row.pid > 0 });
    D.box(ctx, x0, y, gw, 15, C.fill, null);
    if (row.pid < 0) { for (const d of r.decisions) if (d.steps && d.t <= t) D.box(ctx, X(d.t - d.steps), y + 2, Math.max(1, X(d.t) - X(d.t - d.steps)), 11, C.mut, null); }
    else for (const s of r.slices) if (s.pid === row.pid && s.start < t) D.box(ctx, X(s.start), y + 2, Math.max(1, X(Math.min(s.end, t)) - X(s.start)), 11, row.pid === 2 && params.workload === 'hogged' ? C.fill2 : C.ink, C.hair);
  });
  const gy = 40 + rows.length * 20;
  if (S.unload && S.unload.t <= t) { D.rule(ctx, X(S.unload.t), 36, X(S.unload.t), gy, C.acc); }
  if (dec) D.rule(ctx, X(t), 36, X(t), gy, C.mut);
  // the table the policy read at this decision, and its answer
  const ty = gy + 22;
  D.label(ctx, 'the table in the policy’s memory', 12, ty);
  if (S.error) { D.text(ctx, 'rejected at load time:', 12, ty + 20, { color: C.acc }); D.text(ctx, S.error.slice(0, 80), 12, ty + 36, { color: C.acc, size: 10.5 }); D.text(ctx, 'the kernel runs round-robin instead', 12, ty + 52, { color: C.mut, size: 10.5 }); }
  else if (dec) {
    ['index', 'pid', 'weight', 'run', 'wait'].forEach((c, j) => D.text(ctx, c, 12 + j * 54, ty + 18, { size: 10, color: C.mut }));
    dec.table.forEach((e, i) => {
      const on = e.pid === dec.pid, y = ty + 34 + i * 16;
      if (on) D.box(ctx, 8, y - 11, 270, 15, C.sel, null);
      [i, e.pid, e.weight, e.run, e.wait].forEach((v, j) => D.text(ctx, String(v), 12 + j * 54, y, { mono: true, size: 10.5, color: on ? C.acc : C.ink }));
    });
    const y = ty + 34 + dec.table.length * 16 + 8;
    const idx = (pid) => dec.table.findIndex((e) => e.pid === pid);
    if (dec.refused) {
      D.text(ctx, dec.refused.pid ? `the module answered ${idx(dec.refused.pid)} in ${dec.steps} steps: refused` : `the module failed after ${dec.steps} steps`, 12, y, { size: 10.5, color: C.acc });
      D.text(ctx, `round-robin chose ${idx(dec.pid)} instead`, 12, y + 16, { size: 10.5 });
    } else D.text(ctx, dec.policy === 'round-robin' ? 'built-in round-robin: index 0, no steps' : `pick → ${idx(dec.pid)} in ${dec.steps} steps; slice ${dec.slice}`, 12, y, { size: 10.5, color: C.acc });
  } else {
    ['the whole run: step forward to see each decision.', 'At every decision the kernel writes one 16-byte', 'record per runnable process at address 0 (pid,', 'weight, steps run, steps waited), calls pick(n, r)', 'on the teaching machine, and checks the answer.'].forEach((s2, i) => D.text(ctx, s2, 12, ty + 20 + i * 16, { size: 10.5, color: i ? C.ink : C.mut }));
  }
  // the watchdog's view
  const wx = 330;
  D.label(ctx, 'watchdog', wx, ty);
  const checks = [
    ['policy validated, imports nothing', !S.error],
    [`pick returns within ${params.fuel} steps`, !(S.unload && /fuel/.test(S.unload.reason) && S.unload.t <= t)],
    ['answer is a runnable index; slice in range', !(S.unload && /invalid/.test(S.unload.reason) && S.unload.t <= t)],
    [`no process waits longer than ${params.timeout}`, !(S.unload && /starvation/.test(S.unload.reason) && S.unload.t <= t)],
  ];
  checks.forEach(([s, ok], i) => { D.text(ctx, ok ? '✓' : '✗', wx, ty + 20 + i * 17, { bold: true, color: ok ? C.ink : C.acc }); D.text(ctx, s, wx + 16, ty + 20 + i * 17, { size: 10.5, color: ok ? C.ink : C.acc }); });
  if (S.unload && S.unload.t <= t) { D.text(ctx, `unloaded at step ${S.unload.t}:`, wx, ty + 96, { color: C.acc, bold: true, size: 10.5 }); D.text(ctx, S.unload.reason.slice(0, 52), wx, ty + 112, { color: C.acc, size: 10.5 }); }
  else if (dec && wait(dec) !== null) D.text(ctx, `longest wait now: ${wait(dec)} steps`, wx, ty + 96, { size: 10.5, color: C.mut });
  // footer: what choosing cost
  D.rule(ctx, 0, h - 40, w, h - 40, C.hair);
  const spent = r.decisions.filter((d) => d.t <= t).reduce((a, d) => a + d.steps, 0);
  D.text(ctx, `policy steps so far ${spent}`, 12, h - 16, { mono: true, bold: true });
  D.text(ctx, `of ${t} steps of time (${t ? Math.round((100 * spent) / t) : 0}%)`, 210, h - 16, { mono: true });
  const done = r.procs.filter((p) => p.finish !== null && p.finish <= t).map((p) => p.name);
  D.text(ctx, done.length ? `finished: ${done.join(' ')}` : 'none finished yet', w - 12, h - 16, { align: 'right', color: C.mut });
};
const wait = (dec) => (dec.wait === undefined ? null : dec.wait);
