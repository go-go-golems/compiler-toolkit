// Figure 2.4: the ten buffers of the plan, and which step reads or writes each.
const S = require('../_svg.js'), D = require('book:lib/digits'), { readModel } = require('book:lib/onnx'), { makePlan } = require('book:lib/engine2'), { size } = require('book:lib/tensor');
module.exports = () => {
  const p = makePlan(readModel(D.onnx()).graph); let s = ''; const x0 = 262, cw = 80, y0 = 44, rh = 19;
  s += S.text(14, 34, 'buffer', 'lbl mut') + S.text(150, 34, 'shape', 'lbl mut') + S.text(246, 34, 'bytes', 'lbl mut', 'end');
  p.steps.forEach((t, i) => { s += S.text(x0 + cw * i + cw / 2, 20, `step ${i + 1}`, 'mut', 'middle') + S.text(x0 + cw * i + cw / 2, 34, t.kernel, 'b', 'middle'); });
  p.buffers.forEach((b, r) => {
    const y = y0 + rh * r, inter = !b.data && r !== p.input && r !== p.output; s += S.line(14, y, 666, y, 'hair', 0.6);
    s += S.text(14, y + 13, `${r}  ${b.name}`, b.data ? '' : 'b') + S.text(150, y + 13, `[${b.shape.join(', ')}]`, 'mut') + S.text(246, y + 13, (4 * size(b.shape)).toLocaleString('en-US'), 'mut', 'end');
    p.steps.forEach((t, i) => { const w = t.out === r, rd = t.args.includes(r); if (w || rd) s += S.rect(x0 + cw * i + 12, y + 3, cw - 24, rh - 6, w ? 'f-acc' : b.data ? 'f-fill2' : 'f-ink'); });
  });
  const y = y0 + rh * 10 + 16; s += S.line(14, y - 16, 666, y - 16, 'hair', 0.6) + S.rect(x0, y - 8, 12, 11, 'f-acc') + S.text(x0 + 18, y + 1, 'written', 'mut') + S.rect(x0 + 80, y - 8, 12, 11, 'f-ink') + S.text(x0 + 98, y + 1, 'read', 'mut') + S.rect(x0 + 150, y - 8, 12, 11, 'f-fill2') + S.text(x0 + 168, y + 1, 'read, a weight', 'mut');
  return S.svg(680, y + 10, s);
};
