// Figure 2.1: digits.onnx, to scale, and what its parts are.
const S = require('../_svg.js'), D = require('book:lib/digits'), { walk } = require('book:lib/onnx-fields');
module.exports = () => {
  const b = D.onnx(), all = walk(b), n = b.length, x0 = 14, w = 652, X = (p) => x0 + w * p / n; let s = '';
  s += S.text(x0, 18, `digits.onnx, ${n.toLocaleString('en-US')} bytes, to scale`, 'mut');
  const parts = all.filter((f) => f.depth === 1 || (f.depth === 0 && !f.sub));
  s += S.rect(x0, 28, w, 34, 'f-paper');
  for (const f of all) if (f.name === 'raw_data') { s += S.rect(X(f.body), 28, X(f.end) - X(f.body), 34, 'f-fill2'); }
  const init = all.filter((f) => f.name === 'initializer'), names = ['W1', 'b1', 'W2', 'b2'];
  init.forEach((f, i) => { const m = (X(f.start) + X(f.end)) / 2; if (i % 2 === 0) s += S.text(m, 49, `${names[i]}: ${(f.end - f.start).toLocaleString('en-US')}${i ? '' : ' bytes'}`, 'b', 'middle'); });
  s += S.rect(X(0), 28, X(286) - X(0), 34, 'f-acc');
  s += S.path(`M${x0},66 V76 H${S.r(X(286))} V66`, 'acc', 1) + S.line(X(140), 76, X(140), 94, 'acc') + S.text(x0, 108, 'the first 286 bytes, enlarged', 'acc');
  // enlarged: header fields and the five nodes
  const Z = (p) => x0 + w * p / 286, y = 118; s += S.rect(x0, y, w, 30, 'f-paper');
  const cuts = all.filter((f) => f.start < 286 && (f.depth === 0 ? !f.sub : f.depth === 1));
  s += S.text(x0 + 2, y + 44, 'versions', 'mut');
  let k = 0; for (const f of cuts) { s += S.line(Z(f.start), y, Z(f.start), y + 30, 'hair'); if (f.name === 'node') { const op = all.find((g) => g.name === 'op_type' && g.start > f.start).value.slice(1, -1); s += S.text((Z(f.start) + Z(f.end)) / 2, y + 19, op, 'b', 'middle'); if (!k++) s += S.text(Z(f.start) + 2, y + 44, 'five nodes: which operator, and the names of its inputs and outputs', 'mut'); } }
  const nm = cuts.find((f) => f.name === 'name'); s += S.text(Z(nm.start), y + 44, '', 'mut');
  return S.svg(680, 170, s);
};
