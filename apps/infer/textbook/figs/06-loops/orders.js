// Figure 6.1: when each element of b is first touched, for three schedules.
const S = require('../_svg.js'), { nest } = require('book:lib/loops'), { run } = require('book:lib/looprun');
module.exports = () => {
  const K = 6, N = 8, sh = { y: [1, N], a: [1, K], b: [K, N] }; let s = '';
  ['i j k', 'i k j', 'i jj:4 k j'].forEach((sch, q) => { const seen = []; run(nest('y[i,j] = sum(k) a[i,k] * b[k,j]', sh, sch), { y: new Float32Array(N), a: new Float32Array(K), b: new Float32Array(K * N) }, (buf, at) => { if (buf === 'b' && !seen.includes(at)) seen.push(at); }); const X = 14 + q * 224; s += S.text(X, 18, sch, 'b'); seen.forEach((at, i) => { const x = X + (at % N) * 24, y = 30 + Math.floor(at / N) * 24, dark = 1 - i / (K * N - 1); s += `<rect x="${x}" y="${y}" width="23" height="23" class="f-ink" fill-opacity="${S.r(0.08 + 0.72 * dark)}" style="fill-opacity:${S.r(0.08 + 0.72 * dark)}"/>` + `<text x="${x + 11.5}" y="${y + 15}" text-anchor="middle" font-size="9.5" ${dark > 0.5 ? 'style="fill:var(--bg,#fff)"' : ''}>${i + 1}</text>`; }); });
  s += S.text(14, 194, 'the number says when the element is read; a row is what lies together in memory', 'mut'); return S.svg(680, 202, s);
};
