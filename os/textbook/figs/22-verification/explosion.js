// Figure 22.2 — reachable states of the scheduler model with round-robin, for one weight assignment of n processes
// (100, 200, 300, 100, …), n = 1…6, on a logarithmic scale. Measured by lib/verify22.js.
const S = require('../_svg.js');
const P = require('book:lib/programs-22'), V = require('book:lib/verify22');
function measure(maxN = 6) {
  const out = [];
  for (let n = 1; n <= maxN; n++) { const w = Array.from({ length: n }, (_, i) => [100, 200, 300][i % 3]); const r = V.check(V.scheduler({ weights: w, policy: P.rr, k: 8, engine: 'native' })); out.push({ n, states: r.states, transitions: r.transitions }); }
  return out;
}
module.exports = () => {
  const D = measure(), f = (x) => x.toLocaleString('en-US');
  const x0 = 90, y0 = 24, h = 170, W = 540, bw = 56, Y = (v) => y0 + h - (Math.log10(v) / 6) * h;
  let b = S.text(x0, 14, 'reachable states (logarithmic scale)', 'lbl mut');
  for (let e = 0; e <= 6; e++) b += S.line(x0 - 4, Y(10 ** e), x0 + W, Y(10 ** e), 'hair', 1) + S.text(x0 - 8, Y(10 ** e) + 4, f(10 ** e), 'mut', 'end');
  D.forEach((d, i) => {
    const x = x0 + 20 + i * 88, hot = d.n === 4;
    b += S.rect(x, Y(d.states), bw, y0 + h - Y(d.states), hot ? 'f-acc' : 'f-ink', 'stroke="none"');
    b += S.text(x + bw / 2, Y(d.states) - 6, f(d.states), hot ? 'acc' : 'b', 'middle');
    b += S.text(x + bw / 2, y0 + h + 16, `n = ${d.n}`, '', 'middle');
    b += S.text(x + bw / 2, y0 + h + 30, `${f(d.transitions)} trans.`, 'mut', 'middle');
  });
  return S.svg(680, y0 + h + 40, b);
};
module.exports.measure = measure;
if (require.main === module) process.stdout.write(module.exports());
