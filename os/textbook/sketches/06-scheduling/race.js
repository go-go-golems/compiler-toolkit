// race.js — the workload of §6.4 under five scheduling policies at once, on OS-3. Each strip shows which process
// holds the processor at every step; the cursor moves through time. Below: the run queue of one policy (`focus`) at
// the cursor, and the metrics of every policy so far. Change `quantum` and watch round-robin's response time move.
const D = require('book:lib/draw');
const X6 = require('book:lib/sched-06');
const C = D.C;

exports.meta = {
  title: 'Scheduler race',
  chapter: '6',
  about: 'One workload, five policies on OS-3: who runs when, the run queue at the cursor, and turnaround and response time so far.',
  size: [640, 420],
  params: {
    quantum: { value: 50, min: 10, max: 200, step: 10, label: 'quantum (steps)' },
    focus: { value: 'mlfq', options: ['rr', 'priority', 'mlfq', 'lottery', 'stride'] },
    seed: { value: 1, min: 1, max: 9, step: 1, label: 'lottery seed' },
    step: { value: -1, min: -1, max: 300, step: 1, label: 'time ÷ 10 (−1 plays)' },
    rate: { value: 12, min: 1, max: 40, step: 1, label: 'frames per second' },
  },
};

exports.setup = ({ params }) => {
  const runs = X6.POLICIES.map((p) => ({ p, r: X6.race(p, { quantum: params.quantum, seed: params.seed }) }));
  const T = Math.max(...runs.map((x) => x.r.now));
  return { runs, T, n: Math.ceil(T / 10) };
};

// A, B and C are filled with ink, grey and red; D is drawn in outline
const SHADE = { A: [C.ink, null], B: [C.mut, null], C: [C.acc, null], D: [C.paper, C.ink] };

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env;
  const k = D.stepAt(env, S.n, env.params.rate), t = Math.min(S.T, k * 10);
  D.clear(ctx, w, h);
  D.text(ctx, `Scheduler race · quantum ${env.params.quantum}`, 12, 20, { bold: true, size: 13 });
  D.text(ctx, `t = ${t} steps`, w - 12, 20, { align: 'right', bold: true });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  const x0 = 96, gw = w - x0 - 12, X = (s) => x0 + (s / S.T) * gw;
  // legend
  let lx = x0;
  for (const p of X6.WORKLOAD) { D.box(ctx, lx, 38, 10, 10, ...SHADE[p.name]); lx += 14 + D.text(ctx, `${p.name} (w${p.weight})`, lx + 14, 47, { size: 10 }) + 12; }
  // one strip per policy, drawn up to t
  S.runs.forEach(({ p, r }, j) => {
    const y = 58 + j * 30;
    D.text(ctx, X6.NAMES[p], 12, y + 15, { bold: p === env.params.focus, color: p === env.params.focus ? C.acc : C.ink });
    D.box(ctx, x0, y, gw, 20, C.paper, C.hair);
    for (const s of r.slices) if (s.pid && s.end > t) D.box(ctx, X(Math.max(s.start, t)), y + 7, Math.max(1, X(s.end) - X(Math.max(s.start, t))), 6, C.fill2, null);   // the rest of the run, faint
    for (const s of r.slices) {
      if (!s.pid || s.start >= t) continue;
      const name = r.procs[s.pid - 1].name;
      D.box(ctx, X(s.start), y + 2, Math.max(1, X(Math.min(s.end, t)) - X(s.start)), 16, ...SHADE[name]);
    }
  });
  D.rule(ctx, X(t), 52, X(t), 58 + 5 * 30, C.acc);
  // the focus policy's run queue at t: the last decision at or before t
  const F = S.runs.find((x) => x.p === env.params.focus).r, dec = F.decisions.filter((d) => d.t <= t).pop();
  const yq = 222;
  D.label(ctx, `${X6.NAMES[env.params.focus]}: last decision`, 12, yq);
  if (dec) {
    D.text(ctx, `at step ${dec.t}: run queue (head first)`, 12, yq + 18, { color: C.mut, size: 10.5 });
    const rows = ['weight', 'run', 'wait'].concat(env.params.focus === 'mlfq' ? ['level'] : env.params.focus === 'stride' ? ['pass'] : []);
    for (const e of dec.table) e.pass = Math.floor((e.run * 1024) / e.weight);   // stride's pass, as the policy computes it
    rows.forEach((k2, j) => D.text(ctx, k2, 12, yq + 72 + j * 15, { size: 10, color: C.mut }));
    dec.table.forEach((e, i) => {
      const name = F.procs[e.pid - 1].name, on = e.pid === dec.pid, x = 56 + i * 46;
      D.box(ctx, x, yq + 26, 42, 24, on ? C.sel : C.fill2, on ? C.acc : null);
      D.text(ctx, name, x + 21, yq + 43, { align: 'center', bold: true, color: on ? C.acc : C.ink });
      rows.forEach((k2, j) => D.text(ctx, String(e[k2] ?? '–'), x + 38, yq + 72 + j * 15, { mono: true, size: 10, align: 'right' }));
    });
    D.text(ctx, `chose ${F.procs[dec.pid - 1].name} for ${dec.slice} steps`, 12, yq + 72 + rows.length * 15 + 8, { size: 10.5, color: C.acc });
  } else D.text(ctx, 'none yet', 12, yq + 18, { color: C.mut });
  // metrics so far: mean turnaround of the processes finished by t, mean response over the wake-ups served by t
  const mx = 250;
  D.label(ctx, 'so far', mx, yq);
  D.text(ctx, 'finished', mx + 110, yq + 18, { color: C.mut, size: 10, align: 'right' });
  D.text(ctx, 'mean turnaround', mx + 220, yq + 18, { color: C.mut, size: 10, align: 'right' });
  D.text(ctx, 'mean response', mx + 330, yq + 18, { color: C.mut, size: 10, align: 'right' });
  S.runs.forEach(({ p, r }, j) => {
    const y = yq + 36 + j * 18, fin = r.procs.filter((q) => q.finish !== null && q.finish <= t);
    const resp = r.decisions.filter((d) => d.t <= t && d.response !== undefined).map((d) => d.response);
    D.text(ctx, X6.NAMES[p], mx, y, { size: 10.5, color: p === env.params.focus ? C.acc : C.ink });
    D.text(ctx, fin.map((q) => q.name).join(' ') || '–', mx + 110, y, { mono: true, size: 10.5, align: 'right' });
    D.text(ctx, fin.length ? Math.round(fin.reduce((a, q) => a + q.finish - q.arrive, 0) / fin.length) : '–', mx + 220, y, { mono: true, size: 10.5, align: 'right' });
    D.text(ctx, resp.length ? (resp.reduce((a, b) => a + b, 0) / resp.length).toFixed(1) : '–', mx + 330, y, { mono: true, size: 10.5, align: 'right' });
  });
  D.rule(ctx, 0, h - 40, w, h - 40, C.hair);
  D.text(ctx, 'C (red) sleeps 200 steps before each request; D arrives at step 400. Every run is on the teaching machine.', 12, h - 16, { color: C.mut, size: 10.5 });
};
