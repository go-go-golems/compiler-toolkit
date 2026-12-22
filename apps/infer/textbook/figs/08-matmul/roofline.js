// Figure 8.1: the two limits of the book's machine, and the intensity of two schedules.
const S = require('../_svg.js'), P = require('../_plot.js'), M = require('book:lib/measured');
module.exports = () => {
  const a = P.axes({ x: 62, y: 30, w: 430, h: 220, xr: [0.125, 16], yr: [1.5, 50], xt: [0.125, 0.25, 0.5, 1, 2, 4, 8, 16], yt: [2, 5, 10, 20, 30, 50], xf: (v) => (v < 1 ? `1/${1 / v}` : v), xl: 'arithmetic intensity, operations per byte', yl: 'speed, GFLOP/s' }), cache = M.read[2][1], mem = M.read.at(-1)[1]; let s = a.s;
  const roof = (B, cls) => { const knee = M.peak / B, x0 = Math.max(0.125, 1.5 / B); return P.poly([[a.X(x0), a.Y(x0 * B)], [a.X(knee), a.Y(M.peak)], [a.X(16), a.Y(M.peak)]], cls, 1.8); }; s += roof(cache, 'mut dash') + roof(mem, 'ink') + S.text(a.X(16) + 8, a.Y(M.peak) + 4, `P = ${M.peak.toFixed(0)} GFLOP/s`) + S.text(a.X(0.13), a.Y(25), `cache: ${cache.toFixed(0)} GB/s`, 'mut') + S.text(a.X(0.13), a.Y(1.75), `main memory: ${mem.toFixed(0)} GB/s`);
  for (const [I, t, dy] of [[0.5, 'i k jj:8 j:vector', 0], [64 / 72, 'ii:2 jj:16 k i:unroll j:vector', 16]]) { const y = Math.min(M.peak, I * mem); s += S.line(a.X(I), a.Y(1.5), a.X(I), a.Y(y), 'acc', 1.2) + P.dot(a.X(I), a.Y(y), 'f-acc', 3.6) + S.text(a.X(I) + (dy ? 8 : -8), a.Y(3), t, 'acc', dy ? 'start' : 'end', 'font-size="10.5"'); } return S.svg(680, 288, s);
};
