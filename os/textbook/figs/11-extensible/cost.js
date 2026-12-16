// Figure 11.3 — steps per message against the number of clauses k of a conjunctive filter, interpreted and compiled,
// measured on the teaching machine for k = 1…8, with the fitted lines 161k − 5 and 5k.
const S = require('../_svg.js');
const F = require('book:lib/filter11');
const FIELDS = ['from', 'to', 'op', 'len'];
const src = (k) => Array.from({ length: k }, (_, i) => `${FIELDS[i % 4]} == ${i + 1}`).join(' && ');
function data() {
  const view = F.workload().views[0];
  return Array.from({ length: 8 }, (_, i) => { const f = F.parse(src(i + 1)); return { k: i + 1, n: F.bytecode(f.root).length, interpreted: F.filter(f, { mode: 'interpreted' }).match(view).steps, compiled: F.filter(f).match(view).steps }; });
}
module.exports = () => {
  const d = data();
  const P = { x: 70, y: 30, w: 300, h: 170 }, X = (k) => P.x + ((k - 0) / 8) * P.w, Y = (s) => P.y + P.h - (s / 1400) * P.h;
  let b = S.text(P.x, 18, 'steps per message, interpreted and compiled', 'lbl mut');
  for (const s of [0, 400, 800, 1200]) b += S.line(P.x - 4, Y(s), P.x + P.w, Y(s), 'hair', 1) + S.text(P.x - 8, Y(s) + 4, s, 'mut', 'end');
  b += S.line(X(1), Y(161 - 5), X(8), Y(161 * 8 - 5), 'acc dash', 1) + S.line(X(1), Y(5), X(8), Y(40), 'ink dash', 1);
  for (const r of d) b += `<circle cx="${S.r(X(r.k))}" cy="${S.r(Y(r.interpreted))}" r="2.8" class="f-acc"/><circle cx="${S.r(X(r.k))}" cy="${S.r(Y(r.compiled))}" r="2.8" class="f-ink"/>`;
  for (const k of [1, 4, 8]) b += S.text(X(k), P.y + P.h + 16, k, 'mut', 'middle');
  b += S.text(P.x + P.w, P.y + P.h + 30, 'k, clauses in the filter', 'mut', 'end');
  b += S.text(X(3.4), Y(1050), 'interpreted = 161k − 5', 'acc');
  b += S.text(X(4.2), Y(120), 'compiled = 5k', '');
  // right: the table of measurements
  const tx = 420; b += S.text(tx, 18, 'measured', 'lbl mut');
  const cols = [['k', 10], ['bytecode', 90], ['interpreted', 170], ['compiled', 240]];
  for (const [h, dx] of cols) b += S.text(tx + dx, 40, h, 'mut', 'end');
  d.forEach((r, i) => { const y = 58 + i * 17; b += S.text(tx + 10, y, r.k, '', 'end') + S.text(tx + 90, y, r.n, '', 'end') + S.text(tx + 170, y, r.interpreted.toLocaleString('en-US'), 'acc', 'end') + S.text(tx + 240, y, r.compiled, '', 'end'); });
  b += S.text(tx, 58 + 8 * 17 + 6, 'ratio 1,283 / 40 ≈ 32 at k = 8', 'mut');
  return S.svg(680, P.y + P.h + 40, b);
};
module.exports.data = data;
if (require.main === module) process.stdout.write(module.exports());
