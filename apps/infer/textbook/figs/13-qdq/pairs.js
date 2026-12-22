// Figure 13.1: two channels as pairs, and what dot does with them.
const S = require('../_svg.js');
module.exports = () => {
  const a = [3, 7, 2, 5], b = [1, 0, 4, 6], w = [10, -2], X = (i) => 180 + i * 100, cell = (x, y, t, cls = 'f-paper', b2 = '') => S.rect(x, y, 46, 26, cls) + S.text(x + 23, y + 17.5, String(t).replace('-', '−'), b2, 'middle'); let s = S.text(14, 25, 'channel c', 'b') + S.text(14, 59, 'channel c + 1', 'b') + S.text(14, 117, 'pairs, 16 bits each', 'b') + S.text(14, 151, 'two weights, repeated', 'b') + S.text(14, 211, 'dot', 'b') + S.text(14, 245, 'sums, 32 bits each', 'b');
  for (let i = 0; i < 4; i++) { s += cell(X(i), 8, a[i]) + cell(X(i) + 46, 42, b[i], 'f-fill2') + S.arrow(X(i) + 23, 36, X(i) + 23, 97) + S.arrow(X(i) + 69, 70, X(i) + 69, 97); s += cell(X(i), 100, a[i]) + cell(X(i) + 46, 100, b[i], 'f-fill2') + cell(X(i), 134, w[0]) + cell(X(i) + 46, 134, w[1], 'f-fill2') + S.arrow(X(i) + 46, 162, X(i) + 46, 192) + S.text(X(i) + 46, 208, `${a[i]} · 10 − ${b[i]} · 2`, 'mut', 'middle') + S.rect(X(i), 228, 92, 26, 'f-sel') + S.text(X(i) + 46, 245.5, a[i] * w[0] + b[i] * w[1], 'b', 'middle'); }
  s += S.text(600, 25, 'four columns q', 'mut') + S.text(600, 117, 'one vector', 'mut') + S.text(600, 151, 'one vector', 'mut') + S.text(600, 245, 'one vector', 'mut'); return S.svg(690, 262, s);
};
