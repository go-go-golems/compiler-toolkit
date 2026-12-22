// The 32 columns of W1 as pictures: what each of the first layer's sums responds to.
const D = require('book:lib/draw'), N = require('book:lib/digits');
exports.meta = {
  title: 'What the 32 sums look for', chapter: '1', size: [640, 430], still: true,
  about: 'Column j of W1 has one weight per pixel, so it can be drawn as a picture. Black weights push the sum up where the image is dark, red ones pull it down. Click a column.',
  params: { image: { value: 7, min: 0, max: 359, step: 1, label: 'test image' }, column: { value: 5, min: 0, max: 31, step: 1, label: 'column of W1' } },
};
const at = (j) => [20 + 72 * (j % 4), 34 + 48 * Math.floor(j / 4)];
exports.draw = (ctx, env) => {
  const x = N.image(env.params.image).data, { W1, b1 } = N.weights, J = env.params.column, col = (j) => Array.from({ length: 64 }, (_, k) => W1.data[32 * k + j]), sum = (j) => col(j).reduce((s, w, k) => s + w * x[k], b1.data[j]);
  D.clear(ctx, env.w, env.h); D.text(ctx, 'the 32 columns of W1; bars: h[j] for this image', 20, 22, { color: D.C.mut }); const top = 0.55;
  for (let j = 0; j < 32; j++) { const [X, Y] = at(j), h = Math.max(0, sum(j)); D.matrix(ctx, col(j), 8, 8, X, Y, { cell: 5, top }); if (j === J) { ctx.strokeStyle = D.C.acc; ctx.lineWidth = 2; ctx.strokeRect(X - 2, Y - 2, 44, 44); } ctx.fillStyle = h ? D.C.ink : D.C.hair; ctx.fillRect(X + 47, Y + 40 - Math.min(40, 9 * h), 8, Math.max(1, Math.min(40, 9 * h))); }
  const w = col(J), prod = w.map((v, k) => v * x[k]), pos = prod.filter((v) => v > 0).reduce((a, b) => a + b, 0), neg = prod.filter((v) => v < 0).reduce((a, b) => a + b, 0), h1 = sum(J), c = 13;
  D.text(ctx, `the image, a ${N.labels[env.params.image]}`, 330, 28); D.matrix(ctx, x, 8, 8, 330, 36, { cell: c, top: 1 }); D.text(ctx, '×', 446, 92, { size: 18 }); D.text(ctx, `column ${J} of W1`, 470, 28, { color: D.C.acc, bold: true }); D.matrix(ctx, w, 8, 8, 470, 36, { cell: c, top });
  D.text(ctx, 'the 64 products', 330, 168); D.matrix(ctx, prod, 8, 8, 330, 176, { cell: c, top }); 
  const rows = [['black products', pos], ['red products', neg], [`b1[${J}]`, b1.data[J]], ['sum h1', h1], ['after relu, h', Math.max(0, h1)]], m = Math.max(2, ...rows.map((r) => Math.abs(r[1])));
  rows.forEach(([t, v], i) => { const y = 184 + 21 * i; D.text(ctx, t, 470, y + 6, { bold: i > 2 }); D.text(ctx, v.toFixed(2), 620, y + 6, { align: 'right', mono: true, bold: i > 2, color: v < 0 ? D.C.acc : D.C.ink }); });
  D.text(ctx, `h[${J}] for every test image, by digit`, 330, 312, { color: D.C.mut });
  const all = Array.from({ length: 10 }, () => []); for (let i = 0; i < N.count; i++) { const p = N.image(i).data; let s = b1.data[J]; for (let k = 0; k < 64; k++) s += p[k] * W1.data[32 * k + J]; all[N.labels[i]].push(Math.max(0, s)); }
  const hi = Math.max(1, ...all.flat()); all.forEach((v, d) => { const X = 330 + 29 * d; D.text(ctx, d, X + 10, 424, { align: 'center' }); D.rule(ctx, X, 410, X + 22, 410, D.C.hair); v.forEach((h, i) => { ctx.fillStyle = 'rgba(26,26,26,0.35)'; ctx.fillRect(X + 2 + (i * 7) % 17, 408 - 86 * h / hi, 2, 2); }); });
};
exports.pointer = (env, type) => { if (type !== 'down') return; for (let j = 0; j < 32; j++) { const [X, Y] = at(j); if (D.inside(env.mouse, X - 3, Y - 3, 64, 48)) { env.params.column = j; return true; } } };
