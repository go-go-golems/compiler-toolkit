// probe.js — the probe effect and sampling on race. setup runs race once on the teaching machine with the chosen
// kind of observation and records every step. Left: the program, probe lines in red. Middle: the guest's clock and
// its count of iterations, against an unobserved run (grey). Right: the loop's instructions, sampled every `period`
// steps so far, against the exact counts (grey).
const D = require('book:lib/draw');
const { wat } = require('book:lib/wat');
const { decode, Machine } = require('book:lib/machine');
const R = require('book:lib/replay15'), P = require('book:lib/programs-15');
const C = D.C;

exports.meta = {
  title: 'Probe effect and sampling',
  chapter: '15',
  about: 'race counts loop iterations until its budget of milliseconds runs out. Observe it in different ways and see what it prints, and sample it at different periods and see what the profile says.',
  size: [640, 420],
  params: {
    mode: { value: 'none', options: ['none', 'host', 'guarded off', 'unguarded', 'guarded on'] },
    budget: { value: 5, min: 1, max: 40, step: 1, label: 'budget (ms of the step clock)' },
    period: { value: 99, min: 1, max: 120, step: 1, label: 'sampling period (steps)' },
    step: { value: -1, min: -1, max: 5000, step: 1, label: 'step (−1 plays)' },
    rate: { value: 200, min: 1, max: 1000, step: 1, label: 'steps per second' },
  },
};

function run(src, mode) {
  const host = R.consoleClock(); let hits = 0;
  const m = new Machine(decode(wat(src)), { ...host.imports, trace: { hit: () => { hits++; } } });
  if (mode === 'guarded on') m.globals[0] = 1;
  m.call('_start'); const ev = [];
  while (m.running) { const e = m.step(); const f = m.frames[0]; ev.push({ func: e.func, pc: e.pc, n: f && m.frames.length === 1 ? f.locals[1] : null, hits, crossings: m.counters.crossings }); }
  let n = 0; for (const e of ev) { if (e.n !== null) n = e.n; else e.n = n; }
  return { ev, out: host.con.text().trim(), steps: m.counters.steps };
}

exports.setup = ({ params }) => {
  const plain = P.race(params.budget), probed = params.mode === 'none' || params.mode === 'host' ? plain : R.probe(plain, { after: 'loop $work', guard: params.mode !== 'unguarded' });
  const lines = D.funcLines(probed).lines, base = D.funcLines(plain).lines;
  const added = new Set(); for (let i = 0, j = 0; j < lines.length; j++) { if (i < base.length && base[i] === lines[j]) i++; else added.add(j); }
  const loop = lines.indexOf('loop $work'), last = lines.indexOf('br $work'), start = decode(wat(probed)).imports.length;
  const body = []; for (let pc = loop + 1; pc <= last; pc++) body.push(pc);
  const a = run(probed, params.mode), ref = run(plain, 'none');
  const exact = body.map((pc) => a.ev.filter((e) => e.func === start && e.pc === pc).length);
  return { lines, added, body, start, a, ref, exact };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env, E = S.a.ev, p = env.params;
  const k = D.stepAt(env, E.length, p.rate), last = k > 0 ? E[k - 1] : { n: 0, hits: 0, crossings: 1 };
  D.clear(ctx, w, h);
  D.text(ctx, `race, budget ${p.budget} ms · observed: ${p.mode}`, 12, 20, { bold: true, size: 13 });
  const done = k >= E.length;
  D.text(ctx, done ? `prints ${S.a.out}${S.a.out !== S.ref.out ? ` (unobserved: ${S.ref.out})` : ''}` : 'running', w - 12, 20, { align: 'right', bold: true, color: done && S.a.out !== S.ref.out ? C.acc : C.ink });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  // listing: the loop and the lines around it
  D.label(ctx, 'guest: _start', 12, 48);
  const next = k < E.length && E[k].func === S.start ? E[k].pc : -1, lh = 12.6, first = Math.max(0, S.lines.indexOf('loop $work') - 3);
  for (let i = first; i < Math.min(S.lines.length, first + 20); i++) {
    const y = 64 + (i - first) * lh;
    if (i === next) D.box(ctx, 8, y - 9.5, 190, lh, C.sel, null);
    D.text(ctx, S.lines[i], 14, y, { mono: true, size: 9.5, color: S.added.has(i) ? C.acc : C.ink });
  }
  // progress: iterations against steps, this run and the unobserved one
  const gx = 214, gy = 52, gw = 196, gh = 150, N = Math.max(S.ref.ev.length, E.length), nmax = Math.max(1, S.ref.ev[S.ref.ev.length - 1].n);
  D.label(ctx, 'iterations counted, by step', gx, 48);
  D.box(ctx, gx, gy, gw, gh, C.paper, C.hair);
  const X = (s) => gx + (s / N) * gw, Y = (n) => gy + gh - (n / nmax) * (gh - 8);
  ctx.lineWidth = 1.5;
  for (const [ev, col, upto] of [[S.ref.ev, C.hair, S.ref.ev.length], [E, C.ink, k]]) {
    ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(X(0), Y(0));
    for (let s = 0; s < upto; s += 4) ctx.lineTo(X(s), Y(ev[s].n));
    if (upto) ctx.lineTo(X(upto - 1), Y(ev[upto - 1].n));
    ctx.stroke();
  }
  D.text(ctx, `steps ${k}`, gx, gy + gh + 18, { mono: true });
  D.text(ctx, `clock ${Math.floor(k / 100)} ms`, gx + 100, gy + gh + 18, { mono: true });
  D.text(ctx, `iterations ${last.n}`, gx, gy + gh + 36, { mono: true, bold: true });
  D.text(ctx, `crossings ${last.crossings}`, gx, gy + gh + 54, { mono: true });
  D.text(ctx, `probe hits ${last.hits}`, gx + 100, gy + gh + 54, { mono: true, color: last.hits ? C.acc : C.ink });
  // sampling: the loop's instructions, sampled every `period` steps of the first k
  const hx = 430;
  D.label(ctx, `loop, sampled every ${p.period} steps`, hx, 48);
  const sampled = R.sample(E.slice(0, k), p.period), counts = S.body.map((pc) => sampled.filter((e) => e.func === S.start && e.pc === pc).length);
  const exactSoFar = S.body.map((pc) => { let n = 0; for (let j = 0; j < k; j++) if (E[j].func === S.start && E[j].pc === pc) n++; return n; });
  const total = Math.max(1, counts.reduce((a, b) => a + b, 0)), etotal = Math.max(1, exactSoFar.reduce((a, b) => a + b, 0));
  const top = Math.max(...counts.map((c) => c / total), ...exactSoFar.map((c) => c / etotal), 0.01);
  S.body.forEach((pc, i) => {
    const y = 58 + i * 15, bw = 96;
    ctx.fillStyle = C.fill2; ctx.fillRect(hx + 88, y, (exactSoFar[i] / etotal / top) * bw, 6);
    ctx.fillStyle = counts[i] / total > 0.5 ? C.acc : C.ink; ctx.fillRect(hx + 88, y + 6, (counts[i] / total / top) * bw, 6);
    D.text(ctx, S.lines[pc].replace(/^\s+/, '').slice(0, 14), hx, y + 10, { mono: true, size: 9, color: S.added.has(pc) ? C.acc : C.mut });
  });
  D.text(ctx, `${sampled.length} samples; grey: exact share`, hx, 58 + S.body.length * 15 + 14, { color: C.mut });
  D.rule(ctx, 0, h - 40, w, h - 40, C.hair);
  D.text(ctx, `loop: ${S.body.length} steps per iteration${p.mode === 'guarded on' ? ' (probe enabled)' : ''}`, 12, h - 16, { bold: true });
  D.text(ctx, p.mode === 'host' ? 'the host keeps every step event: the guest runs unchanged' : p.mode === 'none' ? 'nobody watches' : 'the probe runs inside the guest', w - 12, h - 16, { align: 'right', color: C.mut });
};
