// Figure 3.4: seven planted bugs against three kinds of test.
const S = require('../_svg.js'), M = require('book:lib/measured'), { BUGS } = require('book:lib/bugs');
module.exports = () => {
  const y0 = 62, rh = 26, X = [14, 196, 330, 476]; let s = ''; const b = M.ir.bugs, w = 180, L = (n) => X[3] + w * Math.log2(n) / 8;
  s += S.text(X[0], 40, 'planted bug', 'lbl mut') + S.text(X[1], 26, 'right digits', 'lbl mut') + S.text(X[1], 40, `(correct: ${b.correct.right})`, 'mut', 'start', 'font-size="10"') + S.text(X[2], 26, 'scores compared', 'lbl mut') + S.text(X[2], 40, 'with the reference', 'mut', 'start', 'font-size="10"') + S.text(X[3], 26, 'random networks until found', 'lbl mut');
  for (const n of [1, 4, 16, 64, 256]) s += S.line(L(n), 48, L(n), y0 + rh * 7 - 6, 'hair', 0.7) + S.text(L(n), 42, n, 'mut', 'middle', 'font-size="10"');
  Object.keys(BUGS).forEach((k, i) => {
    const o = b[k], y = y0 + rh * i; s += S.line(14, y + 15, 666, y + 15, 'hair', 0.6) + S.text(X[0], y + 6, k, 'b');
    const seen = o.right !== b.correct.right; s += S.text(X[1], y + 6, `${o.right}`, seen ? 'b' : 'mut') + S.text(X[1] + 28, y + 6, seen ? 'lower' : 'the same', seen ? '' : 'mut');
    s += S.text(X[2], y + 6, o.differ ? `${o.differ} differ` : 'no difference', o.differ ? 'b' : 'mut');
    s += S.line(L(1), y + 2, L(o.max), y + 2, 'acc', 1.2) + S.rect(L(1), y - 3, Math.max(2, L(o.median) - L(1)), 10, 'f-acc') + S.line(L(o.max), y - 3, L(o.max), y + 7, 'acc', 1.4);
  });
  s += S.text(666, y0 + rh * 7 + 8, 'bar: median of 200 searches; line: the longest', 'mut', 'end', 'font-size="10"');
  return S.svg(680, y0 + rh * 7 + 16, s);
};
