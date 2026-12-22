// Figure 12.1: how often numbers of each size occur in one tensor, and the error of every possible range.
const S = require('../_svg.js'), P = require('../_plot.js'), { hist } = require('book:lib/measured').quant;
module.exports = () => {
  const L = 70, W = 520, top = 24, H = 130, X = (v) => L + v / 16 * W, all = hist.count.reduce((a, b) => a + b, 0), count = [hist.count[0] - hist.zeros * all, ...hist.count.slice(1)];
  const Y = (n) => top + H - (n > 0 ? (Math.log10(Math.max(n, 0.6)) + 0.3) / 5 * H : 0); let s = '';
  for (const e of [0, 1, 2, 3, 4]) s += S.line(L, Y(10 ** e), L + W, Y(10 ** e), 'hair', 0.6) + S.text(L - 6, Y(10 ** e) + 3.5, (10 ** e).toLocaleString('en'), 'mut', 'end', 'font-size="10"');
  const w = hist.max / 64; count.forEach((n, i) => { if (n >= 1) s += S.rect(X(i * w), Y(n), X(w) - L - 1, top + H - Y(n), 'f-mut', 'stroke="none"'); });
  s += S.line(L, top + H, L + W, top + H, 'ink', 1) + S.text(L, 14, 'numbers of this size, in 64 pictures', 'mut') + S.text(X(hist.max), Y(1) - 22, `largest: ${hist.max.toFixed(1)}`, '', 'end');
  const y0 = 196, h = 130, E = (e) => y0 + h - Math.log(e / 0.02) / Math.log(0.6 / 0.02) * h; for (const e of [0.02, 0.05, 0.1, 0.2, 0.5]) s += S.line(L, E(e), L + W, E(e), 'hair', 0.6) + S.text(L - 6, E(e) + 3.5, e, 'mut', 'end', 'font-size="10"');
  for (const v of [0, 2, 4, 6, 8, 10, 12, 14, 16]) s += S.line(X(v), y0 + h, X(v), y0 + h + 4, 'ink', 1) + S.text(X(v), y0 + h + 16, v, 'mut', 'middle', 'font-size="10"');
  s += S.line(L, y0 + h, L + W, y0 + h, 'ink', 1) + S.text(L, y0 - 10, 'typical error, if the range ends here', 'mut') + S.text(L + W, y0 + h + 31, 'size of the numbers; end of the range', 'mut', 'end');
  for (const { bits, e } of hist.curve) { const best = e.reduce((a, b) => (b[1] < a[1] ? b : a)); s += P.poly(e.map(([r, v]) => [X(r), E(v)]), 'ink', 1.6, bits === 6 ? 'stroke-dasharray="5 3"' : bits === 8 ? 'stroke-dasharray="1.5 2.5"' : '') + P.dot(X(best[0]), E(best[1]), 'f-acc', 4) + S.text(X(hist.max) + 6, E(e.at(-1)[1]) + 4, `${bits} bits`, 'b'); if (bits === 4) s += S.line(X(best[0]), top, X(best[0]), E(best[1]) - 5, 'acc dash', 1); }
  return S.svg(660, 366, s);
};
