// Figure 3.3: every difference between engine and reference, against the size of the reference value.
const S = require('../_svg.js'), P = require('../_plot.js'), M = require('book:lib/measured'), { ABS, REL } = require('book:lib/testing');
module.exports = () => {
  const a = P.axes({ x: 62, y: 28, w: 430, h: 260, xr: [1e-6, 40], yr: [1e-10, 40], xt: [1e-6, 1e-4, 1e-2, 1], yt: [1e-10, 1e-8, 1e-6, 1e-4, 1e-2, 1], xf: (v) => (v === 1 ? '1' : '10' + P.sup(Math.round(Math.log10(v)))), yf: (v) => (v === 1 ? '1' : '10' + P.sup(Math.round(Math.log10(v)))), xl: 'size of the reference value, |y|', yl: 'difference, |x − y|' });
  let s = a.s; const pts = (ps, cls) => { const seen = new Set(); let d = ''; for (const [y, e] of ps) { if (e < 1e-10) continue; const px = S.r(a.X(Math.max(y, 1e-6))), py = S.r(a.Y(Math.max(e, 1e-10))), k = `${Math.round(px)},${Math.round(py)}`; if (seen.has(k)) continue; seen.add(k); d += `M${px},${py}h.01`; } return `<path d="${d}" fill="none" class="${cls}" stroke-width="2.6" stroke-linecap="round"/>`; };
  s += pts(M.ir.rounding.points, 'ink') + pts(M.ir.rounding.broken, 'acc');
  const line = (f, cls, w = 1.6) => { const q = []; for (let e = -6; e <= 1.6; e += 0.1) { const y = 10 ** e; q.push([a.X(y), a.Y(f(y))]); } return P.poly(q, cls, w); };
  s += line((y) => ABS + REL * y, 'ink', 2) + line((y) => Math.max(REL * y, 1e-10), 'mut dash', 1.2);
  s += S.text(502, a.Y(ABS + REL * 40) + 4, 'allowed: 10⁻⁵ + 10⁻⁵ · |y|', 'b') + S.text(502, a.Y(0.3), 'matmul stops', 'acc') + S.text(502, a.Y(0.3) + 14, 'one term early', 'acc') + S.text(502, a.Y(3e-7), 'the correct engine:') + S.text(502, a.Y(3e-7) + 14, 'rounding only');
  s += S.text(a.X(1.5e-4), a.Y(2.6e-10), 'relative part alone', 'mut', 'start') ;
  return S.svg(680, 326, s);
};
