// Walkthrough 2.1: topological() on the digit network's nodes, stored in the opposite order.
const S = require('../_svg.js'), D = require('book:lib/digits'), { readModel } = require('book:lib/onnx'), { topological } = require('book:lib/engine2');
const short = (t) => t.replace('/MatMul_1_output_0', 'y0').replace('/MatMul_output_0', 'h0').replace('/Add_output_0', 'h1').replace('/Relu_output_0', 'h');
module.exports = () => {
  const g = readModel(D.onnx()).graph, nodes = [...g.nodes].reverse(), known = ['image', ...Object.keys(g.weights)];
  const want = topological(nodes, known), have = [...known], waiting = [...nodes], order = [], frames = [];
  const draw = (pick) => {
    let s = S.text(14, 20, 'waiting, in file order', 'lbl mut') + S.text(270, 20, 'tensors that exist', 'lbl mut') + S.text(470, 20, 'order so far', 'lbl mut');
    waiting.forEach((n, i) => { const y = 30 + 27 * i, on = n === pick; s += S.rect(14, y, 226, 22, on ? 'f-sel' : 'f-paper') + S.text(22, y + 15, n.op, on ? 'b acc' : 'b') + S.text(76, y + 15, '(', 'mut'); let x = 82; n.inputs.forEach((t, j) => { const ok = have.includes(t), lab = short(t) + (j < n.inputs.length - 1 ? ', ' : ''); s += S.text(x, y + 15, lab, ok ? '' : 'mut it'); x += 5.6 * lab.length + (/W/.test(lab) ? 5 : 2); }); s += S.text(x, y + 15, `) → ${short(n.outputs[0])}`, 'mut'); });
    have.forEach((t, i) => { s += S.rect(270 + 58 * (i % 3), 30 + 27 * Math.floor(i / 3), 52, 22, i >= known.length ? 'f-fill2' : 'f-paper') + S.text(296 + 58 * (i % 3), 45 + 27 * Math.floor(i / 3), short(t), '', 'middle'); });
    order.forEach((n, i) => { s += S.text(470, 45 + 27 * i, `${i + 1}. ${n.op} → ${short(n.outputs[0])}`, i === order.length - 1 ? 'b' : ''); });
    return S.svg(680, 172, s);
  };
  const ready = () => waiting.find((n) => n.inputs.every((t) => have.includes(t)));
  while (waiting.length) {
    const p = ready(); const k = waiting.indexOf(p);
    frames.push({ svg: draw(p), caption: `${k ? `The first ${k === 1 ? 'node waits' : k + ' nodes wait'} for a tensor that does not exist yet (grey italics). ` : ''}${p.op} has all its inputs, so it goes next and \`${short(p.outputs[0])}\` will exist.` });
    waiting.splice(k, 1); order.push(p); have.push(p.outputs[0]);
  }
  if (order.some((n, i) => n !== want[i])) throw new Error('the walkthrough and topological() disagree');
  frames.push({ svg: draw(null), caption: 'No node is waiting. The order is the one in the original file, and `scores` exists.' });
  return { title: 'Ordering five nodes stored backwards', frames };
};
