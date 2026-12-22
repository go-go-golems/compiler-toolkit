// Attention by hand: three places with two numbers each. Change the question and see the shares move.
const D = require('book:lib/draw');
const K = [[1, 0], [0, 1], [1, 1]], V = [[4, 0], [0, 4], [2, 2]], N = ['a', 'b', 'c'];
exports.meta = {
  title: 'Three places', chapter: '17', size: [640, 420],
  about: 'The new row of one place. Its question is multiplied with every key, and the exponentials of these fits become shares. Without the mask, a place also looks at later places.',
  params: { place: { value: 'c', options: N }, q1: { value: 2, min: -3, max: 3, step: 0.5, label: 'question, first number' }, q2: { value: 0, min: -3, max: 3, step: 0.5, label: 'question, second number' }, mask: { value: true }, divide: { value: 1, min: 1, max: 8, step: 1, label: 'fits divided by' } },
};
exports.setup = ({ params: p }) => { const i = N.indexOf(p.place), fit = K.map((k) => (p.q1 * k[0] + p.q2 * k[1]) / p.divide), e = fit.map((f, j) => (p.mask && j > i ? 0 : Math.exp(f))), sum = e.reduce((a, b) => a + b, 0), share = e.map((x) => x / sum); return { i, fit, e, sum, share, row: [0, 1].map((c) => share.reduce((s, w, j) => s + w * V[j][c], 0)) }; };
exports.draw = (ctx, env) => {
  const { i, fit, e, sum, share, row } = env.state, p = env.params; D.clear(ctx, env.w, env.h); const r = (x) => String(+x.toFixed(2)), mono = { mono: true, size: 14, align: 'center' };
  D.text(ctx, `place ${p.place} asks: q = [${p.q1}, ${p.q2}]`, 24, 34, { bold: true, size: 15 }); ['key k', 'value v', 'fit', 'exp', 'share'].forEach((t, c) => D.text(ctx, t, [100, 190, 280, 365, 520][c], 76, { size: 12, align: 'center', color: D.C.mut }));
  N.forEach((n, j) => { const y = 112 + j * 48, off = e[j] === 0, c = off ? D.C.acc : D.C.ink; D.text(ctx, n, 34, y, { bold: true, size: 15, color: j === i ? D.C.acc : D.C.ink }); D.text(ctx, `${K[j][0]}  ${K[j][1]}`, 100, y, mono); D.text(ctx, `${V[j][0]}  ${V[j][1]}`, 190, y, mono); D.text(ctx, r(fit[j]), 280, y, { ...mono, color: off ? '#bdbdbd' : D.C.ink }); D.text(ctx, r(e[j]), 365, y, { ...mono, color: c }); D.box(ctx, 420, y - 15, Math.max(1, 150 * share[j]), 20, D.C.ink, null); D.text(ctx, r(share[j]), 428 + 150 * share[j], y, { mono: true, size: 14, color: c }); });
  D.rule(ctx, 335, 226, 395, 226, D.C.ink); D.text(ctx, r(sum), 365, 246, mono); D.text(ctx, 'sum', 312, 246, { size: 12, align: 'center', color: D.C.mut });
  D.text(ctx, `new row of ${p.place}: [${r(row[0])}, ${r(row[1])}]`, 24, 300, { bold: true, size: 15 }); [0, 1].forEach((c) => D.text(ctx, `${share.map((s, j) => `${r(s)} · ${V[j][c]}`).join(' + ')} = ${r(row[c])}`, 24, 328 + c * 22, { mono: true, size: 13 })); const top = Math.max(...share); D.para(ctx, top > 0.9 && share.filter((s) => s > 0).length > 1 ? 'Nearly everything comes from one place.' : p.mask && i === 0 ? 'The first place can only look at itself, whatever it asks.' : p.mask ? 'The shares of the places that may be seen add up to 1.' : 'Without the mask, the network sees what it is supposed to guess.', 24, 386, 560, { size: 13 });
};
