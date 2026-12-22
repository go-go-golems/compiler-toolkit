// One output of the first matmul, its 64 products added in four orders of 32-bit arithmetic.
const D = require('book:lib/draw'), N = require('book:lib/digits'), { ABS, REL } = require('book:lib/testing');
exports.meta = {
  title: 'The same sum in four orders', chapter: '3', size: [640, 400], still: true,
  about: 'The 64 products of one element of x · W1, added in different orders with 32-bit numbers, and the difference from the exact sum.',
  params: { image: { value: 7, min: 0, max: 359, step: 1, label: 'test image' }, column: { value: 20, min: 0, max: 31, step: 1, label: 'column of the result' } },
};
const f = Math.fround, fwd = (a) => a.reduce((s, v) => f(s + v), 0);
const pairs = (a) => { let b = a; while (b.length > 1) b = Array.from({ length: Math.ceil(b.length / 2) }, (_, i) => f(b[2 * i] + (b[2 * i + 1] ?? 0))); return b[0]; };
const lanes = (a, L) => { const s = new Array(L).fill(0); a.forEach((v, i) => { s[i % L] = f(s[i % L] + v); }); return fwd(s); };
const ORDERS = [['first to last', fwd], ['last to first', (a) => fwd([...a].reverse())], ['neighbours in pairs', pairs], ['16 sums side by side', (a) => lanes(a, 16)]];
exports.draw = (ctx, env) => {
  const { image, column: j } = env.params, x = N.image(image).data, w = N.weights.W1.data, p = [], C = (v) => (v ? D.C.ink : D.C.hair); let exact = 0, mag = 0;
  for (let k = 0; k < 64; k++) { const t = f(x[k] * w[32 * k + j]); p.push(t); exact += x[k] * w[32 * k + j]; mag += Math.abs(t); }
  D.clear(ctx, env.w, env.h); D.label(ctx, `the 64 products x[k] · W1[k, ${j}]`, 20, 22);
  const top = Math.max(...p.map(Math.abs)) || 1; D.rule(ctx, 20, 72, 620, 72, D.C.hair); p.forEach((v, k) => { ctx.fillStyle = C(v); const h = 40 * v / top; ctx.fillRect(20 + 9.375 * k, 72 - Math.max(0, h), 8, Math.max(0.6, Math.abs(h))); });
  D.text(ctx, `sum of the sizes |x·W| = ${mag.toFixed(2)}`, 20, 134); D.text(ctx, `exact sum = ${exact.toPrecision(8)}`, 300, 134, { bold: true });
  const rows = ORDERS.map(([n, g]) => { const v = g(p); return [n, v, Math.abs(v - exact)]; }), allowed = ABS + REL * Math.abs(exact), relOnly = REL * Math.abs(exact), hi = allowed * 1.3, X = (e) => 380 + 230 * Math.min(1, e / hi);
  D.label(ctx, 'order of additions', 20, 166); D.label(ctx, '32-bit result', 180, 166); D.label(ctx, 'difference', 290, 166); D.label(ctx, 'against what is allowed', 380, 166);
  rows.forEach(([n, v, d], i) => { const y = 176 + 30 * i; D.text(ctx, n, 20, y + 15); D.text(ctx, v.toPrecision(9), 180, y + 15, { mono: true }); D.text(ctx, d ? d.toExponential(1) : '0', 290, y + 15, { mono: true }); D.box(ctx, 380, y + 4, 230, 14, D.C.fill, null); ctx.fillStyle = D.C.ink; ctx.fillRect(380, y + 4, Math.max(1, X(d) - 380), 14); });
  D.rule(ctx, X(allowed), 170, X(allowed), 300, D.C.acc); D.text(ctx, 'allowed', X(allowed) - 4, 314, { color: D.C.acc, align: 'right' }); D.rule(ctx, X(relOnly), 170, X(relOnly), 324, D.C.mut); D.text(ctx, 'relative part alone', X(relOnly) + 4, 328, { color: D.C.mut, size: 10 });
  const worst = Math.max(...rows.map((r) => r[2])), distinct = new Set(rows.map((r) => r[1])).size;
  D.text(ctx, `${distinct} different result${distinct > 1 ? 's' : ''} from the same numbers. Largest difference: ${worst.toExponential(1)}, which is ${(worst / Math.abs(exact)).toExponential(1)} of the sum`, 20, 362, { bold: true });
  D.text(ctx, `and ${(worst / mag).toExponential(1)} of the sum of the sizes. One 32-bit rounding is at most 6.0e-8 of the number rounded.`, 20, 380);
};
