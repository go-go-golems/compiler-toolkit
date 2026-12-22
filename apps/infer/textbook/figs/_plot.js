// figs/_plot.js: logarithmic axes shared by the measurement figures. axes() returns x → pixels, y → pixels and the drawn frame.
const S = require('./_svg.js');
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹', sup = (n) => (n < 0 ? '⁻' : '') + String(Math.abs(n)).split('').map((c) => SUP[c]).join('');
function axes({ x, y, w, h, xr, yr, xt, yt, xl, yl, xf = String, yf = String }) {
  const X = (v) => x + (Math.log(v / xr[0]) / Math.log(xr[1] / xr[0])) * w, Y = (v) => y + h - (Math.log(v / yr[0]) / Math.log(yr[1] / yr[0])) * h;
  let s = '';
  for (const t of xt) s += S.line(X(t), y, X(t), y + h, 'hair', 0.6) + S.text(X(t), y + h + 14, xf(t), 'mut', 'middle', 'font-size="10"');
  for (const t of yt) s += S.line(x, Y(t), x + w, Y(t), 'hair', 0.6) + S.text(x - 6, Y(t) + 3.5, yf(t), 'mut', 'end', 'font-size="10"');
  s += S.line(x, y + h, x + w, y + h, 'ink', 1) + S.line(x, y, x, y + h, 'ink', 1);
  if (xl) s += S.text(x + w, y + h + 28, xl, 'mut', 'end'); if (yl) s += S.text(x, y - 9, yl, 'mut');
  return { X, Y, s };
}
const poly = (pts, cls, w = 1.5, extra = '') => `<polyline points="${pts.map(([a, b]) => `${S.r(a)},${S.r(b)}`).join(' ')}" fill="none" class="${cls}" stroke-width="${w}"${extra ? ' ' + extra : ''}/>`;
const dot = (x, y, cls = 'f-ink', r = 3) => `<circle cx="${S.r(x)}" cy="${S.r(y)}" r="${r}" class="${cls}"${/paper/.test(cls) ? ' stroke="currentColor"' : ''}/>`;
const time = (ns) => (ns >= 1e6 ? `${+(ns / 1e6).toPrecision(3)} ms` : ns >= 1e3 ? `${+(ns / 1e3).toPrecision(3)} µs` : `${+ns.toPrecision(3)} ns`);
module.exports = { axes, poly, dot, time, sup };
