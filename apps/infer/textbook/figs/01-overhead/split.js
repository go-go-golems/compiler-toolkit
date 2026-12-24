// Figure 1.4: time of one request against the images in it, for PyTorch and for the book's framework, with fitted lines.
const S = require('../_svg.js'), P = require('../_plot.js'), M = require('book:lib/measured'), { fitLine } = require('book:lib/bench');
module.exports = () => {
  const a = P.axes({ x: 62, y: 30, w: 400, h: 230, xr: [1, 256], yr: [3e3, 5e6], xt: [1, 2, 4, 8, 16, 32, 64, 128, 256], yt: [1e4, 1e5, 1e6], xl: 'images in the request, B', yl: 'time of the request', yf: P.time });
  let s = a.s;
  for (const [k, pts, cls, name, y] of [['js', M.batch, 'ink', 'lib/eager.js', 60], ['pt', M.torchBatch, 'acc', 'PyTorch', 196]]) {
    const f = fitLine(pts), line = []; for (let e = 0; e <= 32; e++) { const B = 2 ** (e / 4); line.push([a.X(B), a.Y(f.a + f.b * B)]); }
    s += P.poly(line, cls, 1.4); for (const [B, t] of pts) s += P.dot(a.X(B), a.Y(t), cls === 'acc' ? 'f-acc' : 'f-ink');
    s += S.text(480, y, name, cls === 'acc' ? 'acc b' : 'b') + S.text(480, y + 16, `t(B) = ${(f.a / 1000).toFixed(1)} + ${(f.b / 1000).toFixed(cls === 'acc' ? 3 : 1)} · B µs`, cls === 'acc' ? 'acc' : '');
    s += S.text(480, y + 32, `at B = 1, ${Math.round(100 * f.a / (f.a + f.b))} % is the constant part`, 'mut');
  }
  return S.svg(680, 296, s);
};
