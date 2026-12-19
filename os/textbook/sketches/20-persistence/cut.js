// cut.js — two bank accounts on two nodes pay each other 30 per cent of their balance every round, over a link of
// latency 5; the money is always 100. A global checkpoint is taken either by each node on its own (independent: A at
// tick `a`, B at tick `b`) or by Chandy and Lamport's algorithm started by A at tick `a` (markers). Each step is a
// tick. Watch the payments in flight when each node records, and the total of what was recorded.
const { banks, recorded, money } = require('book:lib/os11');
const D = require('book:lib/draw');
const C = D.C;
const T = 32;

exports.meta = {
  title: 'Consistent checkpoint',
  chapter: '20',
  about: 'Two processes that pay each other, checkpointed independently or with Chandy–Lamport markers; does the recorded money add up?',
  size: [640, 420],
  params: {
    mode: { value: 'independent', options: ['independent', 'markers'] },
    a: { value: 12, min: 0, max: 25, step: 1, label: 'A records at tick (or starts the markers)' },
    b: { value: 3, min: 0, max: 25, step: 1, label: 'B records at tick (independent only)' },
    step: { value: -1, min: -1, max: T, step: 1, label: 'tick (−1 plays)' },
    rate: { value: 3, min: 1, max: 20, step: 1, label: 'ticks per second' },
  },
};

exports.setup = ({ params }) => {
  const w = banks();
  w.at(params.a, 'A', params.mode);
  if (params.mode === 'independent') w.at(params.b, 'B', 'independent');
  w.run({ until: T + 1 });
  let rec = null; try { rec = recorded(w); } catch (e) { rec = null; }
  return { w, rec };
};

exports.draw = (ctx, env) => {
  const { w: W, h, state: S } = env, P = env.params, w = S.w;
  const k = D.stepAt(env, T, P.rate);
  D.clear(ctx, W, h);
  D.text(ctx, `OS-11 · two banks · ${P.mode === 'markers' ? 'Chandy–Lamport markers' : 'independent checkpoints'}`, 12, 20, { bold: true, size: 13 });
  D.text(ctx, `t = ${k}`, W - 12, 20, { align: 'right', bold: true, mono: true });
  D.rule(ctx, 0, 30, W, 30, C.hair);
  // lanes, time downwards
  const xA = 120, xB = 330, Y = (t) => 60 + (t / T) * 330;
  D.text(ctx, 'node A', xA, 50, { bold: true, align: 'center' }); D.text(ctx, 'node B', xB, 50, { bold: true, align: 'center' });
  D.rule(ctx, xA, 54, xA, Y(T), C.mut); D.rule(ctx, xB, 54, xB, Y(T), C.mut);
  const side = (m) => w.channels[m.ch].from.split('/')[0];
  const rt = S.rec ? { A: S.rec.parts.A.tick, B: S.rec.parts.B.tick } : {};
  for (const m of w.log) {
    if (m.sent > k) continue;
    const f = side(m), x1 = f === 'A' ? xA : xB, x2 = f === 'A' ? xB : xA, t2 = Math.min(m.at, k), fr = (t2 - m.sent) / (m.at - m.sent);
    const inT = S.rec && m.marker === null && m.sent <= rt[f] && m.at > rt[f === 'A' ? 'B' : 'A'];
    const orphan = S.rec && m.marker === null && m.sent > rt[f] && m.at <= rt[f === 'A' ? 'B' : 'A'];
    const col = m.marker !== null ? C.mut : (inT || orphan) && k >= Math.max(rt.A, rt.B) ? C.acc : C.ink;
    ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.setLineDash(m.marker !== null ? [4, 3] : []);
    ctx.beginPath(); ctx.moveTo(x1, Y(m.sent)); ctx.lineTo(x1 + fr * (x2 - x1), Y(m.sent) + fr * (Y(m.at) - Y(m.sent))); ctx.stroke(); ctx.setLineDash([]);
    D.text(ctx, m.marker !== null ? 'marker' : String(m.v), x1 + (f === 'A' ? -6 : 6), Y(m.sent) + 4, { size: 10, align: f === 'A' ? 'right' : 'left', color: col });
  }
  for (const n of ['A', 'B']) if (S.rec && rt[n] <= k) { const x = n === 'A' ? xA : xB; ctx.fillStyle = C.acc; ctx.fillRect(x - 14, Y(rt[n]) - 1.5, 28, 3); D.text(ctx, 'records', x, Y(rt[n]) + 15, { size: 10, color: C.acc, align: 'center' }); }
  // the totals
  const px = 430;
  D.label(ctx, 'money, live', px, 70);
  D.text(ctx, '100 at every tick', px, 88, { mono: true, size: 10.5 });   // checked for every tick by checks/20-persistence.js
  D.label(ctx, 'what the checkpoint recorded', px, 124);
  if (!S.rec) { D.text(ctx, 'nothing committed', px, 142, { color: C.mut }); return; }
  const done = k >= Math.max(rt.A, rt.B) + (P.mode === 'markers' ? 5 : 0);
  const p = S.rec.parts;
  let y = 142;
  for (const n of ['A', 'B']) { if (rt[n] <= k) D.text(ctx, `${n} at ${rt[n]}: balance ${p[n].balance}`, px, y, { mono: true, size: 10.5 }); y += 16; }
  const tr = [...p.A.inTransit, ...p.B.inTransit];
  if (P.mode === 'markers') { D.text(ctx, done ? `in transit: ${tr.join(' + ') || 'none'}` : 'in transit: recording…', px, y, { mono: true, size: 10.5 }); y += 16; }
  else { D.text(ctx, 'in transit: not recorded', px, y, { mono: true, size: 10.5, color: C.mut }); y += 16; }
  if (done) D.text(ctx, `total ${S.rec.total}`, px, y + 10, { bold: true, size: 14, color: S.rec.total === 100 ? C.ink : C.acc });
  if (done && S.rec.total !== 100) D.text(ctx, 'payments lost or counted twice (red)', px, y + 30, { size: 10, color: C.acc });
};
