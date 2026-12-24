// Figure 3.2: what each comparison can and cannot see.
const S = require('../_svg.js');
module.exports = () => {
  let s = ''; const box = (x, w, t, u, cls = 'f-paper') => S.rect(x, 66, w, 42, cls) + S.text(x + w / 2, 84, t, 'b', 'middle') + S.text(x + w / 2, 99, u, 'mut', 'middle', 'font-size="10"');
  s += box(14, 112, 'digits.onnx', 'what PyTorch wrote', 'f-fill2') + box(214, 132, 'IR', 'importGraph') + box(434, 132, 'engine', 'planOf, kernels');
  s += S.arrow(126, 87, 210, 87) + S.text(168, 80, 'import', '', 'middle') + S.arrow(346, 87, 430, 87) + S.text(388, 80, 'plan', '', 'middle');
  s += S.arrow(280, 66, 280, 45) + S.text(280, 38, 'reference interpreter', '', 'middle') + S.arrow(500, 66, 500, 45) + S.text(500, 38, 'runtime', '', 'middle') + S.arrow(70, 66, 70, 45) + S.text(70, 38, 'ONNX Runtime', '', 'middle');
  s += S.path('M70,24 V14 H500 V24', 'mut dash', 1.2) + S.text(168, 10, '', 'mut');
  s += S.path('M284,24 V18 H496 V24', 'acc', 1.6) + S.text(390, 31, 'compared here', 'acc', 'middle');
  s += S.text(14, 134, 'verify', 'b') + S.text(62, 134, 'reads the IR alone. It finds IR that cannot mean anything, for every input at once.');
  s += S.text(14, 154, 'red', 'acc b') + S.text(62, 154, 'finds mistakes in the plan and in the kernels, on any network, with no other program needed.');
  s += S.text(14, 174, 'dashed', 'mut b') + S.text(62, 174, 'also finds mistakes in the import, but only on networks that exist as ONNX files.');
  return S.svg(680, 184, s);
};
