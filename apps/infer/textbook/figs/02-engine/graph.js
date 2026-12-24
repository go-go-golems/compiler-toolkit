// Figure 2.3: the digit network as a graph, read from the file.
const S = require('../_svg.js'), D = require('book:lib/digits'), { readModel } = require('book:lib/onnx');
module.exports = () => {
  const g = readModel(D.onnx()).graph; let s = ''; const W = 74, G = 50, x0 = 66, y = 66; const X = (i) => x0 + i * (W + G);
  s += S.text(14, y + 20, 'image', 'b') + S.arrow(46, y + 16, X(0) - 3, y + 16);
  g.nodes.forEach((n, i) => {
    s += S.rect(X(i), y, W, 32, 'f-paper') + S.text(X(i) + W / 2, y + 20, n.op, 'b', 'middle');
    const w = n.inputs.find((t) => g.weights[t]);
    if (w) s += S.rect(X(i) + 10, 14, W - 20, 24, 'f-fill2') + S.text(X(i) + W / 2, 30, w, '', 'middle') + S.arrow(X(i) + W / 2, 38, X(i) + W / 2, y - 3);
    const last = i === g.nodes.length - 1; s += S.arrow(X(i) + W, y + 16, last ? X(i) + W + 14 : X(i + 1) - 3, y + 16);
    if (!last) s += S.text(X(i) + W / 2 + 62, y + 63, ['h0', 'h1', 'h', 'y0'][i], '', 'middle');
    s += S.text(X(i) + W / 2 + (last ? 14 : 62), y + 50 + (last ? 0 : 0), last ? 'scores' : n.outputs[0], last ? 'b' : 'mut', 'middle', 'font-size="9.5"');
  });
  return S.svg(680, 138, s);
};
