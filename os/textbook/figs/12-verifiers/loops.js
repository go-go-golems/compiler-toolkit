// Figure 12.4 — the verifier's work (instructions analysed) against a loop's bound n, for count-to-n (lib/programs-12.js
// countTo), following every iteration (unroll) or joining and widening at the loop head (widen). The budget of
// 100,000 instructions stops the first at n = 14,286.
const S = require('../_svg.js');
const O = require('book:lib/os6');
const P = require('book:lib/programs-12');
const { wat } = require('book:lib/wat');
const NS = [1, 10, 100, 1000, 2000, 4000, 6000, 8000, 10000, 12000, 14000, 14285];
function data() { return NS.map((n) => ({ n, unroll: O.verify(wat(P.countTo(n))).work, widen: O.verify(wat(P.countTo(n)), { loops: 'widen' }).work })); }
module.exports = () => {
  const d = data(), Pn = { x: 76, y: 30, w: 380, h: 180 }, X = (n) => Pn.x + (n / 16000) * Pn.w, Y = (v) => Pn.y + Pn.h - (v / 120000) * Pn.h;
  let b = S.text(Pn.x, 18, 'instructions analysed, against the loop bound n', 'lbl mut');
  for (const v of [0, 40000, 80000, 120000]) b += S.line(Pn.x - 4, Y(v), Pn.x + Pn.w, Y(v), 'hair', 1) + S.text(Pn.x - 8, Y(v) + 4, v.toLocaleString('en-US'), 'mut', 'end');
  b += S.line(Pn.x, Y(100000), Pn.x + Pn.w, Y(100000), 'acc dash', 1) + S.text(Pn.x + 6, Y(100000) - 6, 'budget: 100,000 instructions', 'acc');
  b += S.line(X(14286), Pn.y, X(14286), Pn.y + Pn.h, 'mut dot', 1) + S.text(X(14286) - 4, Pn.y + 2, 'n = 14,286: rejected', 'mut', 'end');
  b += `<polyline points="${d.map((r) => `${S.r(X(r.n))},${S.r(Y(r.unroll))}`).join(' ')}" fill="none" class="ink" stroke-width="1.2"/>`;
  for (const r of d) b += `<circle cx="${S.r(X(r.n))}" cy="${S.r(Y(r.unroll))}" r="2.6" class="f-ink"/><circle cx="${S.r(X(r.n))}" cy="${S.r(Y(r.widen))}" r="2.6" class="f-acc"/>`;
  for (const n of [0, 4000, 8000, 12000, 16000]) b += S.text(X(n), Pn.y + Pn.h + 16, n.toLocaleString('en-US'), 'mut', 'middle');
  b += S.text(Pn.x + Pn.w, Pn.y + Pn.h + 32, 'n, the loop’s bound', 'mut', 'end');
  b += S.text(X(4600), Y(52000), 'unroll: 7n + 4', '');
  b += S.text(X(4600), Y(9000), 'widen: 25 for every n ≥ 3', 'acc');
  const tx = 540; b += S.text(tx, 46, 'n', 'mut', 'end') + S.text(tx + 70, 46, 'unroll', 'mut', 'end') + S.text(tx + 120, 46, 'widen', 'mut', 'end');
  [1, 10, 100, 1000, 10000, 14285].forEach((n, i) => { const r = d.find((x) => x.n === n), y = 64 + i * 17; b += S.text(tx, y, n.toLocaleString('en-US'), '', 'end') + S.text(tx + 70, y, r.unroll.toLocaleString('en-US'), '', 'end') + S.text(tx + 120, y, r.widen, 'acc', 'end'); });
  return S.svg(680, Pn.y + Pn.h + 42, b);
};
module.exports.data = data;
if (require.main === module) process.stdout.write(module.exports());
