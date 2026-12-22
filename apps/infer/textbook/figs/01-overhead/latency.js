// Figure 1.3: 20,000 single requests to each of two versions, as histograms on a logarithmic time axis.
const S = require('../_svg.js'), P = require('../_plot.js'), M = require('book:lib/measured');
module.exports = () => {
  let s = ''; const xr = [8000, 300000], x = 62, w = 590;
  [['eager', 'lib/eager.js: five new arrays per request'], ['byhand', 'lib/byhand.js: no new arrays, no lookups, no checks']].forEach(([k, name], i) => {
    const m = M.single[k], y = 34 + i * 128, h = 78;
    const a = P.axes({ x, y, w, h, xr, yr: [0.8, 12000], xt: [1e4, 2e4, 5e4, 1e5, 2e5], yt: [1, 100, 10000], xf: P.time, yf: (v) => v.toLocaleString('en-US'), xl: i ? 'time of one request' : '' });
    s += a.s + S.text(x, y - 10, name, 'b');
    for (const [b, n] of m.hist) { const l = 2 ** (b / 16), r = 2 ** ((b + 1) / 16); if (l < xr[0] || r > xr[1]) continue; s += `<rect x="${S.r(a.X(l))}" y="${S.r(a.Y(n))}" width="${S.r(a.X(r) - a.X(l) - 0.6)}" height="${S.r(y + h - a.Y(n))}" class="f-ink"/>`; }
    for (const [q, lab] of [['median', 'median'], ['p99', 'p99'], ['p999', 'p99.9']]) s += S.line(a.X(m[q]), y - 4, a.X(m[q]), y + h, 'acc', 1.2) + S.text(a.X(m[q]) + 4, y + 6, `${lab} ${P.time(m[q])}`, 'acc', 'start', 'font-size="10"');
  });
  s += S.text(x + w, 18, 'requests per bar', 'mut', 'end');
  return S.svg(680, 282, s);
};
