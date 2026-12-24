// Figure 2.5: the engine file, with the positions the writer chose.
const S = require('../_svg.js'), D = require('book:lib/digits'), { readModel } = require('book:lib/onnx'), { build } = require('book:lib/engine2');
module.exports = () => {
  const f = build(readModel(D.onnx())), n = new DataView(f.buffer).getUint32(8, true), h = JSON.parse(new TextDecoder().decode(f.subarray(12, 12 + n))), start = Math.ceil((12 + n) / 64) * 64; let s = '';
  const x0 = 14, y = 40, H = 40, seg = [[0, 8, 'magic', 'minirt02', 74], [8, 12, 'length', String(n), 56], [12, 12 + n, 'header', 'the plan, as JSON', 128], [12 + n, start, 'padding', `${start - 12 - n} zeros`, 56]];
  let x = x0; for (const [a, b, t, v, w] of seg) { s += S.rect(x, y, w, H, t === 'padding' ? 'f-fill' : 'f-paper') + S.text(x + w / 2, y + 17, t, 'b', 'middle') + S.text(x + w / 2, y + 32, v, 'mut', 'middle', 'font-size="10"') + S.text(x, y - 6, a, 'mut', 'start', 'font-size="10"'); x += w; }
  const names = ['W1', 'b1', 'W2', 'b2'], ws = h.buffers.filter((b) => b.at !== undefined), wid = [116, 44, 64, 42];
  ws.forEach((b, i) => { const at = start + b.at, len = 4 * b.shape.reduce((p, q) => p * q, 1); s += S.rect(x, y, wid[i], H, 'f-fill2') + S.text(x + wid[i] / 2, y + 17, names[i], 'b', 'middle') + S.text(x + wid[i] / 2, y + 32, len.toLocaleString('en-US'), 'mut', 'middle', 'font-size="10"') + S.text(x, y - 6, at.toLocaleString('en-US'), at % 64 === 0 ? 'acc' : 'mut', 'start', 'font-size="10"'); x += wid[i]; });
  { const last = ws[ws.length - 1], end = start + last.at + 4 * last.shape[0]; s += S.rect(x, y, 56, H, 'f-fill') + S.text(x + 28, y + 17, 'padding', 'b', 'middle') + S.text(x + 28, y + 32, `${f.length - end} zeros`, 'mut', 'middle', 'font-size="10"') + S.text(x, y - 6, end.toLocaleString('en-US'), 'mut', 'start', 'font-size="10"'); }
  s += S.text(x0, y + H + 20, 'Numbers above the boxes are positions in the file. Every red one is a multiple of 64. Widths are not to scale.', 'mut');
  return S.svg(680, y + H + 30, s);
};
