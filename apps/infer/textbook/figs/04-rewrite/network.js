// Figure 4.4: the second network before and after the rules.
const S = require('../_svg.js'), strip = require('../_strip.js'), P = require('book:lib/pictures'), { readModel } = require('book:lib/onnx4'), E = require('book:lib/engine4'), R = require('book:lib/rewrite');
module.exports = () => {
  const fresh = () => E.importGraph(readModel(P.onnx()).graph), a = fresh(), b = fresh(); R.trace(b); const ops = (f) => f.values().filter((v) => !v.is('ret') && !v.is('weight')), gone = new Set(['sub', 'div', 'norm', 'exp']);
  const A = ops(a), B = ops(b), keep = b.values('transpose')[0], isGone = (v) => gone.has(v.kind) || (v.is('transpose') && `${v.perm}` !== '0,2,3,1') || v === a.values('transpose').slice(-2)[0] || (v.is('mul')) ;
  const one = strip(A, { y: 34, style: (v) => (isGone(v) ? { cls: 'f-sel', text: 'acc b', frame: true } : v.is('conv') || v.is('matmul') ? { cls: 'f-fill2', text: 'b' } : {}) }), two = strip(B, { y: one.height + 34, style: (v) => (v.is('conv') || v.is('matmul') ? { cls: 'f-fill2', text: 'b' } : v.kind === 'reshape' ? { text: 'mut' } : {}) });
  return S.svg(680, two.height - 8, S.text(14, 20, `as exported: ${A.length} operations`, 'b') + S.text(666, 20, 'red: replaced or removed by a rule', 'acc', 'end') + one.s + S.text(14, one.height + 20, `after the rules: ${B.length} operations, one of which (reshape) moves no number`, 'b') + two.s);
};
