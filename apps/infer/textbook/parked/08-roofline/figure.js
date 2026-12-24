// Figure 1.5: the two limits of this machine and one kernel, at two sizes of the weight matrix, under them.
const S = require('../_svg.js'), P = require('../_plot.js'), M = require('book:lib/measured');
module.exports = () => {
  const a = P.axes({ x: 62, y: 30, w: 430, h: 240, xr: [0.125, 16], yr: [1.5, 50], xt: [0.125, 0.25, 0.5, 1, 2, 4, 8, 16], yt: [2, 5, 10, 20, 30, 50], xf: (v) => (v < 1 ? `1/${1 / v}` : v), xl: 'arithmetic intensity, FLOP per byte', yl: 'speed, GFLOP/s' });
  const cache = M.read.find(([b]) => b === 256 * 1024)[1], mem = M.read[M.read.length - 1][1];
  let s = a.s;
  const roof = (B, cls) => { const knee = M.peak / B, x0 = Math.max(0.125, 1.5 / B); return P.poly([[a.X(x0), a.Y(x0 * B)], [a.X(knee), a.Y(M.peak)], [a.X(16), a.Y(M.peak)]], cls, 1.8); };
  s += roof(cache, 'mut dash') + roof(mem, 'ink');
  s += S.text(a.X(16) + 8, a.Y(M.peak) + 4, `arithmetic: ${M.peak.toFixed(0)} GFLOP/s`);
  s += S.text(a.X(0.13), a.Y(25), `cache: ${cache.toFixed(0)} GB/s`, 'mut') + S.text(a.X(0.2), a.Y(2.5), `main memory: ${mem.toFixed(0)} GB/s`);
  for (const [N, cls] of [[256, 'mut'], [4096, 'acc']]) {
    const pts = M.rows[N].map(([R, g]) => [R / 2, g]); s += P.poly(pts.map(([I, g]) => [a.X(I), a.Y(g)]), cls + (N === 256 ? ' dot' : ''), 1.2);
    for (const [I, g] of pts) s += P.dot(a.X(I), a.Y(g), N === 256 ? 'f-paper' : 'f-acc', 3.4);
    if (N === 4096) M.rows[N].forEach(([R, g]) => { s += S.text(a.X(R / 2) + 6, a.Y(g) + 14, `R = ${R}`, 'acc', 'start', 'font-size="10"'); });
    const last = pts[pts.length - 1]; s += S.text(a.X(16) + 8, a.Y(last[1]) + 4, N === 256 ? '256 KB of weights' : '64 MB of weights', N === 256 ? 'mut' : 'acc') + S.line(a.X(last[0]) + 6, a.Y(last[1]), a.X(16) + 4, a.Y(last[1]), 'hair', 0.8);
  }
  return S.svg(680, 306, s);
};
