// race.js — k slow streams read two ways on OS-4: readiness (poll, then read each readable stream) and completion
// (put every read in the submission ring, then wait for completions). Both run the same arrivals; each step is one
// tick of the kernel's clock. Every box is one crossing, at the tick it happened.
const P = require('book:lib/programs-09');
const D = require('book:lib/draw');
const C = D.C;

exports.meta = {
  title: 'Readiness against completion',
  chapter: '9',
  about: 'Read k streams that arrive over time, by poll-then-read and by submission and completion rings, and count the crossings each costs.',
  size: [640, 420],
  params: {
    k: { value: 4, min: 1, max: 12, step: 1, label: 'streams' },
    pattern: { value: 'spread', options: ['spread', 'pairs', 'burst'] },
    step: { value: -1, min: -1, max: 12, step: 1, label: 'tick (−1 plays)' },
    rate: { value: 1, min: 1, max: 6, step: 1, label: 'ticks per second' },
  },
};

exports.setup = ({ params }) => {
  const run = (style) => { const ev = []; const kk = P.bootIO(style, params.k, params.pattern, { probe: (p, K, e) => { if (e && e.crossing) ev.push({ t: K.files.time, name: e.crossing.name, block: !!e.suspend, bytes: K.counters.bytes }); } }); const r = kk.run(); return { ev, r }; };
  const A = run('poll'), B = run('uring');
  const ticks = Math.max(...P.streams(params.k, params.pattern).map((s) => s.at));
  return { A, B, ticks, arrivals: P.streams(params.k, params.pattern) };
};

exports.draw = (ctx, env) => {
  const { w, h, state: S, params } = env;
  const t = D.stepAt(env, S.ticks, params.rate);
  D.clear(ctx, w, h);
  D.text(ctx, `${params.k} streams · ${params.pattern}`, 12, 20, { bold: true, size: 13 });
  D.text(ctx, `tick ${t} of ${S.ticks}`, w - 12, 20, { align: 'right', bold: true });
  D.rule(ctx, 0, 30, w, 30, C.hair);
  const X = (tt) => 110 + (tt / Math.max(1, S.ticks)) * (w - 200);
  D.label(ctx, 'arrivals', 12, 52);
  for (let tt = 0; tt <= S.ticks; tt++) { D.rule(ctx, X(tt), 40, X(tt), 330, tt === t ? C.acc : C.rule); D.text(ctx, tt, X(tt), 344, { align: 'center', size: 9.5, color: C.mut }); }
  const arrived = {}; S.arrivals.forEach((s, i) => { const n = arrived[s.at] = (arrived[s.at] || 0) + 1; D.box(ctx, X(s.at) - 5, 40 + n * 7, 10, 6, s.at <= t ? C.ink : C.fill2, null); });
  const lane = (y, label, R, col) => {
    D.text(ctx, label, 12, y, { bold: true });
    const seen = R.ev.filter((e) => e.t <= t), per = {};
    seen.forEach((e) => { const i = (per[e.t] = (per[e.t] || 0) + 1) - 1; const x = X(e.t) + 3 + (i % 2) * 30, yy = y - 12 + Math.floor(i / 2) * 15; D.box(ctx, x, yy, 28, 13, e.block ? C.fill2 : C.paper, C.mut); D.text(ctx, e.name, x + 14, yy + 10, { size: 8, align: 'center', color: col }); });
    D.text(ctx, `${seen.length + 1} crossings so far`, 12, y + 16, { size: 10, color: col });

  };
  lane(110, 'readiness', S.A, C.ink);
  lane(240, 'completion', S.B, C.acc);
  D.rule(ctx, 0, h - 52, w, h - 52, C.hair);
  D.text(ctx, `whole run: readiness ${S.A.r.counters.crossings} crossings, ${S.A.r.counters.bytes} bytes copied; completion ${S.B.r.counters.crossings} crossings, ${S.B.r.counters.bytes} bytes copied`, 12, h - 32, { size: 10.5 });
  D.text(ctx, 'grey box: the call blocked until a later tick. Counts include the kernel’s call of _start.', 12, h - 14, { size: 10, color: C.mut });
};
