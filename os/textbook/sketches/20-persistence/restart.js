// restart.js — OS-11 runs three processes and checkpoints them every `interval` ticks; at wall time `crash` the
// machine fails, stays down for 5 ticks, and restarts from the last checkpoint that committed. Each step is one tick
// of wall time. With output = direct, characters printed after that checkpoint appear twice; with output = commit,
// the kernel holds output until the checkpoint that produced it has committed.
const { office, crashAndRestart } = require('book:lib/os11');
const D = require('book:lib/draw');
const C = D.C;
const DOWN = 5;

exports.meta = {
  title: 'OS-11 restart stepper',
  chapter: '20',
  about: 'Run, checkpoint, crash and restore: three processes survive a crash without saving anything themselves.',
  size: [640, 420],
  params: {
    interval: { value: 10, min: 2, max: 40, step: 1, label: 'checkpoint every (ticks)' },
    crash: { value: 28, min: -1, max: 170, step: 1, label: 'crash at wall time (−1: never)' },
    output: { value: 'direct', options: ['direct', 'commit'] },
    step: { value: -1, min: -1, max: 200, step: 1, label: 'wall tick (−1 plays)' },
    rate: { value: 8, min: 1, max: 30, step: 1, label: 'ticks per second' },
  },
};

exports.setup = ({ params }) => {
  const base = office({ every: params.interval, output: params.output }).run();
  if (params.crash < 0 || params.crash >= base.tick) return { base, crashed: false, n: base.tick + 1 };
  const r = crashAndRestart({ crash: params.crash, downtime: DOWN, every: params.interval, output: params.output });
  const n = params.crash + DOWN + (r.world.tick - r.at.tick) + 1;
  return { base, r, crashed: true, n };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S } = env, P = env.params;
  const k = D.stepAt(env, S.n, P.rate);
  D.clear(ctx, w, h);
  D.text(ctx, `OS-11 · checkpoint every ${P.interval} ticks · output ${P.output}`, 12, 20, { bold: true, size: 13 });
  D.text(ctx, `wall time ${k}`, w - 12, 20, { align: 'right', bold: true, mono: true });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  // which world is running at wall time k, and its logical tick
  let world, tick, phase;
  if (!S.crashed || k < P.crash) { world = S.crashed ? S.r.old : S.base; tick = k; phase = 'running'; }
  else if (k < P.crash + DOWN) { world = null; tick = null; phase = 'down'; }
  else { world = S.r.world; tick = S.r.at.tick + (k - P.crash - DOWN); phase = 'restarted'; }
  const tr = world ? world.trace.filter((x) => 'screen' in x && x.tick <= tick).pop() : null;
  D.text(ctx, phase === 'down' ? 'the machine is down: memory is gone, the store and the screen survive' : phase === 'restarted' ? `restarted from the checkpoint of tick ${S.r.at.tick - 1}; logical tick ${tick}` : `logical tick ${tick}`, 12, 50, { color: phase === 'running' ? C.ink : C.acc });
  // processes
  ['count', 'producer', 'consumer'].forEach((name, i) => {
    const x = 12 + i * 208, st = tr && tr.procs[name];
    D.box(ctx, x, 62, 196, 64, phase === 'down' ? C.paper : C.fill, C.hair);
    D.text(ctx, name, x + 8, 80, { bold: true });
    D.text(ctx, st ? st.status : phase === 'down' ? 'gone' : 'starting', x + 188, 80, { align: 'right', color: C.mut, size: 10 });
    D.text(ctx, st ? `steps ${st.steps}` : '', x + 8, 100, { mono: true, size: 10.5 });
  });
  // the store: committed checkpoints so far, in wall time
  const cps = [];
  const add = (wd, ofs) => wd.trace.filter((x) => x.checkpoint).forEach((x) => cps.push({ wall: x.tick < 0 ? 0 : x.tick + ofs, tick: x.tick, epoch: x.checkpoint.epoch }));
  if (S.crashed) { add(S.r.old, 0); add(S.r.world, P.crash + DOWN - S.r.at.tick); } else add(S.base, 0);
  const seen = cps.filter((c) => c.wall <= k && (!S.crashed || c.wall < P.crash || c.wall >= P.crash + DOWN));
  D.label(ctx, 'the store: checkpoints committed', 12, 148);
  const last = seen[seen.length - 1];
  D.text(ctx, last ? `${seen.length} so far; the last is epoch ${last.epoch}, of tick ${last.tick < 0 ? 'boot' : last.tick}` : 'none yet', 12, 166, { mono: true, size: 10.5 });
  // timeline of wall time
  const X = (t) => 12 + (t / Math.max(S.n, 1)) * (w - 24), ty = 200;
  D.rule(ctx, X(0), ty, X(S.n), ty, C.mut);
  for (const c of cps) { ctx.fillStyle = c.wall <= k ? C.ink : C.hair; ctx.fillRect(X(c.wall) - 1, ty - 8, 2, 8); }
  if (S.crashed) { ctx.fillStyle = C.sel; ctx.fillRect(X(P.crash), ty - 10, X(P.crash + DOWN) - X(P.crash), 12); D.text(ctx, '×', X(P.crash), ty + 4, { color: C.acc, bold: true, align: 'center', size: 14 }); }
  ctx.fillStyle = C.acc; ctx.fillRect(X(k) - 1, ty - 14, 2, 18);
  D.text(ctx, 'checkpoints', X(0), ty + 16, { size: 9.5, color: C.mut });
  // the screen, outside the store
  const screen = (S.crashed ? S.r.world : S.base).screen, at = (S.crashed ? S.r.world : S.base).screenAt;
  const shown = screen.filter((c, i) => at[i] <= k);
  let dupFrom = Infinity, dupTo = -1;
  if (S.crashed && P.output === 'direct') { const n = S.r.before.screen.length, m = S.base.screenAt.filter((t) => t <= S.r.at.tick - 1).length; dupFrom = n; dupTo = n + (n - m); }
  D.label(ctx, 'the screen: outside the store', 12, 244);
  D.box(ctx, 12, 252, w - 24, 34, C.fill, C.hair);
  shown.forEach((c, i) => D.text(ctx, c, 20 + i * 12.5, 274, { mono: true, size: 12, color: i >= dupFrom && i < dupTo ? C.acc : C.ink, bold: i >= dupFrom && i < dupTo }));
  const base = S.base.screen.join(''), fin = screen.join('');
  if (k >= S.n - 1) D.text(ctx, fin === base ? 'the same screen as a run without the crash' : `${fin.length - base.length} characters printed twice`, 12, 310, { color: fin === base ? C.ink : C.acc, bold: true });
  D.rule(ctx, 0, h - 40, w, h - 40, C.hair);
  const lost = S.crashed ? Object.keys(S.r.before.steps).reduce((s, n) => s + S.r.before.steps[n] - S.r.at.steps[n], 0) : 0;
  D.text(ctx, S.crashed ? `the crash threw away ${lost} steps of work, redone after the restart` : 'no crash', 12, h - 16, { mono: true, size: 10.5 });
};
