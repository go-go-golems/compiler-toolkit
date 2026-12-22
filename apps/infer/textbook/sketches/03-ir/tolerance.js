// The two parts of the tolerance as sliders: what they accept from a correct engine and from a wrong one.
const D = require('book:lib/draw'), T = require('book:lib/testing'), I = require('book:lib/ir'), { compile } = require('book:lib/engine3'), { BUGS } = require('book:lib/bugs');
exports.meta = {
  title: 'Where to draw the line', chapter: '3', size: [640, 430], still: true,
  about: 'Every dot is one number computed by an engine on a random network: its size to the right, its difference from the reference upwards. Everything under the line is accepted. Set the line so that it separates black from red.',
  params: { abs: { value: -5, min: -10, max: 0, step: 0.25, label: 'absolute part, 10^…' }, rel: { value: -5, min: -10, max: 0, step: 0.25, label: 'relative part, 10^…' }, bug: { value: 'matmul stops early', options: Object.keys(BUGS), label: 'the wrong engine' }, scale: { value: 0, min: -5, max: 5, step: 1, label: 'size of the inputs, 10^…' } },
};
exports.setup = ({ params }) => {
  const good = [], bad = [], nets = 400, k = 10 ** params.scale; let badNets = 0;
  for (let seed = 1; seed <= nets; seed++) {
    const { fn, x } = T.randomGraph(seed), input = { ...x, data: x.data.map((v) => v * k) }, r = I.resultOf(fn), want = I.interpret(fn, [input]).get(r).data; let wrong = false;
    [[good, {}], [bad, BUGS[params.bug]]].forEach(([list, broken], q) => { const got = compile(fn, broken)(input).out.data; let w = null; for (let i = 0; i < want.length; i++) { const d = Math.abs(got[i] - want[i]), s = Math.abs(want[i]); if (d > 0 && (!w || d / (1e-30 + s) > w[1] / (1e-30 + w[0]))) w = [s, d]; } if (w && (q === 0 || w[1] > 1e-4 * Math.max(k * 1e-3, w[0] * 1e-2))) list.push([...w, seed]); });
  }
  return { good, bad, nets };
};
exports.draw = (ctx, env) => {
  const { good, bad, nets } = env.state, A = 10 ** env.params.abs, R = 10 ** env.params.rel, lx = [-10, 7], ly = [-16, 7], X = (v) => 60 + 400 * (Math.max(lx[0], Math.min(lx[1], Math.log10(v || 1e-30))) - lx[0]) / (lx[1] - lx[0]), Y = (v) => 340 - 300 * (Math.max(ly[0], Math.min(ly[1], Math.log10(v))) - ly[0]) / (ly[1] - ly[0]), allow = (s) => A + R * s;
  D.clear(ctx, env.w, env.h); D.label(ctx, 'difference from the reference', 60, 24);
  for (let l = -8; l <= 6; l += 2) { D.rule(ctx, X(10 ** l), 40, X(10 ** l), 340, D.C.rule); if (l % 4 === 0) D.text(ctx, D.pow10(l), X(10 ** l), 356, { align: 'center', color: D.C.mut }); } for (let l = -15; l <= 5; l += 5) { D.rule(ctx, 60, Y(10 ** l), 460, Y(10 ** l), D.C.hair); D.text(ctx, D.pow10(l), 54, Y(10 ** l) + 4, { align: 'right', color: D.C.mut }); } D.text(ctx, 'size of the reference value', 460, 374, { align: 'right', color: D.C.mut });
  ctx.fillStyle = 'rgba(26,26,26,0.06)'; ctx.beginPath(); ctx.moveTo(60, 340); for (let l = lx[0]; l <= lx[1]; l += 0.1) ctx.lineTo(X(10 ** l), Y(allow(10 ** l))); ctx.lineTo(460, 340); ctx.fill(); ctx.strokeStyle = D.C.ink; ctx.lineWidth = 2; ctx.beginPath(); for (let l = lx[0]; l <= lx[1]; l += 0.1) ctx[l === lx[0] ? 'moveTo' : 'lineTo'](X(10 ** l), Y(allow(10 ** l))); ctx.stroke();
  for (const [s, d] of good) { ctx.fillStyle = d > allow(s) ? D.C.acc : D.C.ink; ctx.globalAlpha = 0.8; ctx.fillRect(X(s) - 1.5, Y(d) - 1.5, 3, 3); } ctx.globalAlpha = 1; for (const [s, d] of bad) { ctx.strokeStyle = D.C.acc; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(X(s), Y(d), 3, 0, 7); ctx.stroke(); }
  const alarm = good.filter(([s, d]) => d > allow(s)).length, missed = bad.filter(([s, d]) => d <= allow(s)).length; D.text(ctx, 'correct engine', 480, 60, { bold: true }); D.text(ctx, `${alarm} of ${nets} networks`, 480, 80, { color: alarm ? D.C.acc : D.C.ink, bold: !!alarm }); D.text(ctx, 'rejected without reason', 480, 96, { color: D.C.mut });
  D.text(ctx, 'wrong engine', 480, 140, { bold: true, color: D.C.acc }); D.text(ctx, `${missed} of ${bad.length} mistakes`, 480, 160, { color: missed ? D.C.acc : D.C.ink, bold: !!missed }); D.text(ctx, 'accepted by the line', 480, 176, { color: D.C.mut }); D.text(ctx, `(${nets - bad.length} networks do not`, 480, 192, { color: D.C.mut, size: 10 }); D.text(ctx, 'show this mistake)', 480, 205, { color: D.C.mut, size: 10 });
  D.text(ctx, !alarm && !missed ? 'The line separates rounding from mistakes.' : alarm && missed ? 'Too strict for some numbers and too generous for others.' : alarm ? 'Too strict: ordinary rounding is reported as a mistake.' : 'Too generous: real mistakes pass as rounding.', 20, 402, { bold: true, size: 13, color: !alarm && !missed ? D.C.ink : D.C.acc }); D.text(ctx, 'Then change the size of the inputs and see which of the two parts has to follow.', 20, 421, { color: D.C.mut });
};
