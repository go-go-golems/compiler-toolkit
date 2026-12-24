// makePlan, one node at a time: names become numbers, and a shape rule fills in the next shape.
const D = require('book:lib/draw'), N = require('book:lib/digits'), { readModel } = require('book:lib/onnx'), { makePlan } = require('book:lib/engine2');
exports.meta = {
  title: 'From names to numbers', chapter: '2', size: [640, 440],
  about: 'The function makePlan of §2.2 at work on the digit network. It walks over the nodes once. Every name it meets is already in the table, because the node that wrote it came before.',
  params: { step: { value: -1, min: -1, max: 15, step: 1, label: 'step (−1 plays)' }, rate: { value: 1.2, min: 0.2, max: 5, step: 0.1, label: 'steps per second' } },
};
exports.setup = () => { const g = readModel(N.onnx()).graph; return { g, plan: makePlan(g) }; };
const RULE = { MatMul: ([a, b]) => [`columns of the first [${a.join(', ')}]`, `= rows of the second [${b.join(', ')}]`], Add: ([a, b]) => [`columns of [${a.join(', ')}]`, `= numbers in [${b.join(', ')}]`], Relu: ([a]) => [`the shape stays [${a.join(', ')}]`, ''] };
exports.draw = (ctx, env) => {
  const { g, plan } = env.state, k = D.stepAt(env, 15, env.params.rate), node = k > 0 ? Math.min(4, Math.floor((k - 1) / 3)) : -1, phase = k > 0 ? (k - 1) % 3 : -1, known = 5 + Math.max(0, node) + (phase === 2 ? 1 : 0), steps = node < 0 ? 0 : node + (phase === 2 ? 1 : 0), s = node >= 0 ? plan.steps[node] : null, short = (t) => t.replace('_output_0', '…').replace(/^\//, '/');
  D.clear(ctx, env.w, env.h); D.label(ctx, 'nodes, from the file', 20, 22);
  g.nodes.forEach((n, i) => { const y = 32 + 30 * i, on = i === node; D.box(ctx, 20, y, 236, 25, on ? D.C.sel : D.C.paper, on ? D.C.acc : D.C.hair); D.text(ctx, n.op, 28, y + 16, { bold: true, color: i < node || (on && phase === 2) ? D.C.mut : D.C.ink }); D.text(ctx, `${n.inputs.map(short).join(', ')} → ${short(n.outputs[0])}`, 78, y + 16, { size: 9.5, color: i < node ? D.C.mut : D.C.ink }); });
  D.label(ctx, 'buffers', 290, 22); D.label(ctx, 'shape', 460, 22);
  plan.buffers.forEach((b, i) => { const y = 32 + 24 * i, have = i < known, read = s && phase < 2 && s.args.includes(i), wrote = s && phase === 2 && s.out === i; if (read || wrote) D.box(ctx, 284, y, 336, 21, read ? D.C.fill2 : D.C.sel, wrote ? D.C.acc : null); D.text(ctx, i, 300, y + 15, { bold: true, align: 'center', color: wrote ? D.C.acc : have ? D.C.ink : D.C.hair }); if (have) { D.text(ctx, b.name, 320, y + 15, { size: 10.5 }); D.text(ctx, `[${b.shape.join(', ')}]`, 460, y + 15, { mono: true, size: 10.5, color: wrote ? D.C.acc : D.C.ink }); D.text(ctx, b.data ? `${b.data.length.toLocaleString('en')} numbers` : '', 550, y + 15, { size: 10, color: D.C.mut }); } });
  D.label(ctx, 'steps', 20, 206); plan.steps.slice(0, steps).forEach((t, i) => D.text(ctx, `{ kernel: '${t.kernel}', args: [${t.args}], out: ${t.out} }`, 20, 224 + 17 * i, { mono: true, size: 10.5, color: i === node && phase === 2 ? D.C.acc : D.C.ink, bold: i === node && phase === 2 }));
  const y = 338; D.rule(ctx, 20, y - 18, 620, y - 18, D.C.hair);
  if (node < 0) { D.text(ctx, 'First the input and the weights get buffers. Their shapes are in the file.', 20, y, { bold: true, size: 12.5 }); return; }
  const n = g.nodes[node], shapes = s.args.map((b) => plan.buffers[b].shape);
  if (phase === 0) { D.text(ctx, `${n.op} reads ${n.inputs.join(' and ')}.`, 20, y, { bold: true, size: 12.5 }); D.text(ctx, `In the table these are the numbers ${s.args.join(' and ')}. The kernel is '${s.kernel}'.`, 20, y + 20, { size: 12 }); }
  if (phase === 1) { const [p, q] = RULE[n.op](shapes); D.text(ctx, 'Do the shapes fit, and what comes out?', 20, y, { bold: true, size: 12.5 }); D.text(ctx, `${p} ${q}`, 20, y + 20, { size: 12 }); D.text(ctx, `The result is [${plan.buffers[s.out].shape.join(', ')}].`, 20, y + 38, { size: 12, color: D.C.acc, bold: true }); }
  if (phase === 2) { D.text(ctx, `${n.outputs[0]} gets buffer ${s.out}, and the step is complete.`, 20, y, { bold: true, size: 12.5 }); D.text(ctx, node === 4 ? 'That was the last node. The runtime needs only the two lists.' : 'The next node will find this name in the table.', 20, y + 20, { size: 12 }); }
};
