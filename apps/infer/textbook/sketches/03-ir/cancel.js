// A running sum that grows, cancels, and leaves its rounding error beside a small result.
const D = require('book:lib/draw'), N = require('book:lib/digits');
exports.meta = {
  title: 'A sum that cancels', chapter: '3', size: [640, 430],
  about: 'The 64 products of one element of x · W1 are added one by one. Above, the sum so far. Below, how far the 32-bit sum is from the exact one, and how small the final result is in comparison.',
  params: { image: { value: 37, min: 0, max: 359, step: 1, label: 'test image' }, column: { value: 0, min: 0, max: 31, step: 1, label: 'column of the result' }, order: { value: 'as they come', options: ['as they come', 'last to first', 'positive ones first', 'smallest first', 'largest first'], label: 'order' }, step: { value: -1, min: -1, max: 64, step: 1, label: 'products added (−1 plays)' }, rate: { value: 12, min: 1, max: 40, step: 1, label: 'products per second' } },
};
exports.setup = ({ params: { image, column, order } }) => {
  const x = N.image(image).data, w = N.weights.W1.data, f = Math.fround; let p = Array.from({ length: 64 }, (_, k) => [x[k] * w[32 * k + column], f(x[k] * w[32 * k + column])]);
  if (order === 'last to first') p.reverse(); else if (order === 'positive ones first') p = [...p.filter((v) => v[0] >= 0), ...p.filter((v) => v[0] < 0)]; else if (order !== 'as they come') p.sort((a, b) => (order === 'smallest first' ? 1 : -1) * (Math.abs(a[0]) - Math.abs(b[0])));
  let e = 0, s = 0; const run = [[0, 0]]; for (const [a, b] of p) { e += a; s = f(s + b); run.push([s, s - e]); } return { p, run, exact: e, size: p.reduce((a, v) => a + Math.abs(v[0]), 0) };
};
exports.draw = (ctx, env) => {
  const { p, run, exact, size } = env.state, k = D.stepAt(env, 64, env.params.rate), X = (i) => 70 + 8.4 * i, top = Math.max(...run.map((r) => Math.abs(r[0]))) || 1, big = Math.max(...run.map((r) => Math.abs(r[1])), 1e-9), Y = (v) => 124 - 84 * v / top, Z = (v) => 298 - 54 * v / big; D.clear(ctx, env.w, env.h);
  D.label(ctx, 'the sum so far', 70, 24); D.rule(ctx, 70, 124, 610, 124, D.C.ink); D.text(ctx, top.toFixed(1), 62, 44, { align: 'right', color: D.C.mut }); D.text(ctx, '0', 62, 128, { align: 'right', color: D.C.mut }); D.text(ctx, (-top).toFixed(1), 62, 212, { align: 'right', color: D.C.mut });
  for (let i = 1; i <= k; i++) { const a = run[i - 1][0], b = run[i][0]; ctx.fillStyle = p[i - 1][0] < 0 ? D.C.acc : D.C.ink; ctx.fillRect(X(i - 1) + 1, Math.min(Y(a), Y(b)), 6.6, Math.max(0.7, Math.abs(Y(a) - Y(b)))); } D.text(ctx, 'black: adds, red: subtracts', 610, 24, { align: 'right', color: D.C.mut });
  D.label(ctx, '32-bit sum minus exact sum', 70, 232); D.rule(ctx, 70, 298, 610, 298, D.C.ink); D.text(ctx, big.toExponential(0), 62, 248, { align: 'right', color: D.C.mut }); ctx.strokeStyle = D.C.acc; ctx.lineWidth = 1.8; ctx.beginPath(); for (let i = 0; i <= k; i++) ctx.lineTo(X(i), Z(run[i][1])); ctx.stroke();
  const [s, d] = run[k]; D.rule(ctx, X(k), 30, X(k), 354, D.C.hair); D.text(ctx, `after ${k} of 64: sum ${s.toPrecision(7)}, error ${Math.abs(d).toExponential(1)}`, 20, 380, { bold: true, size: 12.5 });
  if (k === 64) { const e = Math.abs(run[64][1]); D.text(ctx, `The error is ${(e / size).toExponential(1)} of the sum of the sizes (${size.toFixed(1)}), and ${(e / Math.abs(exact)).toExponential(1)} of the result (${exact.toPrecision(3)}).`, 20, 400, { size: 12 }); D.text(ctx, Math.abs(exact) < size / 100 ? 'The large parts cancelled. The error they made did not.' : 'Little cancelled here, so the error is small beside the result too.', 20, 419, { size: 12, color: D.C.acc, bold: true }); }
};
