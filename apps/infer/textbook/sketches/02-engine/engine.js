// The engine file for the digit network, built in this page and run one step at a time.
const D = require('book:lib/draw'), N = require('book:lib/digits'), { readModel } = require('book:lib/onnx'), E = require('book:lib/engine2'), { tensor, size } = require('book:lib/tensor'), kernels = require('book:lib/kernels');
exports.meta = {
  title: 'Running the engine', chapter: '2', size: [640, 420],
  about: 'digits.onnx is built into an engine in this page; the plan then runs step by step on one picture. Red is written, black is read.',
  params: { image: { value: 7, min: 0, max: 359, step: 1, label: 'test image' }, step: { value: 0, min: -1, max: 5, step: 1, label: 'step (−1 plays)' }, rate: { value: 1, min: 1, max: 4, step: 1, label: 'steps per second' } },
};
exports.setup = () => { const src = N.onnx(), model = readModel(src), file = E.build(model), names = E.makePlan(E.sorted(model.graph)).buffers.map((b) => b.name), n = new DataView(file.buffer).getUint32(8, true); return { src, file, names, plan: JSON.parse(new TextDecoder().decode(file.subarray(12, 12 + n))), start: Math.ceil((12 + n) / E.ALIGN) * E.ALIGN }; };
exports.draw = (ctx, env) => {
  const { src, file, names, plan, start } = env.state, k = D.stepAt(env, plan.steps.length, env.params.rate);
  const buf = plan.buffers.map((b) => (b.at === undefined ? tensor(b.shape) : tensor(b.shape, new Float32Array(file.buffer, start + b.at, size(b.shape))))), full = plan.buffers.map((b) => b.at !== undefined);
  buf[plan.input].data.set(N.image(env.params.image).data); full[plan.input] = true;
  for (let i = 0; i < k; i++) { const s = plan.steps[i]; kernels[s.kernel](buf[s.out], ...s.args.map((a) => buf[a])); full[s.out] = true; }
  const now = plan.steps[k - 1]; D.clear(ctx, env.w, env.h);
  D.text(ctx, `digits.onnx ${src.length.toLocaleString('en-US')} bytes  →  digits.engine ${file.length.toLocaleString('en-US')} bytes`, 20, 24, { color: D.C.mut });
  D.label(ctx, 'steps', 20, 52); plan.steps.forEach((s, i) => { const on = i === k - 1, y = 62 + 26 * i; D.box(ctx, 20, y, 190, 22, on ? '#fbe3e6' : i < k ? D.C.fill2 : D.C.paper, on ? D.C.acc : D.C.hair); D.text(ctx, `${s.kernel}(${[s.out, ...s.args].join(', ')})`, 28, y + 15, { mono: true, bold: on }); });
  D.text(ctx, 'the first number is the output', 20, 208, { color: D.C.mut, size: 10 });
  D.label(ctx, 'buffers', 236, 52);
  buf.forEach((t, i) => {
    const y = 60 + 32 * i, w = now && now.out === i, r = now && now.args.includes(i), b = plan.buffers[i];
    D.text(ctx, i, 236, y + 17, { bold: true, color: w ? D.C.acc : D.C.ink }); D.text(ctx, names[i], 252, y + 12, { size: 10 }); D.text(ctx, `[${b.shape.join(', ')}]`, 252, y + 24, { size: 10, color: D.C.mut });
    D.box(ctx, 372, y, 248, 26, D.C.fill, w ? D.C.acc : r ? D.C.ink : D.C.rule);
    if (full[i]) { const d = t.data, n = Math.min(124, d.length), m = Math.max(...d.map(Math.abs)) || 1, bw = 246 / n; for (let j = 0; j < n; j++) { const v = 12 * d[j] / m; ctx.fillStyle = w ? D.C.acc : r ? D.C.ink : '#a8a8a8'; ctx.fillRect(373 + bw * j, y + 13 - Math.max(0, v), Math.max(0.8, bw - 0.6), Math.max(0.5, Math.abs(v))); } } else D.text(ctx, 'not written yet', 380, y + 17, { size: 10, color: D.C.mut });
  });
  const y = buf[plan.output].data; let best = 0; for (let j = 1; j < 10; j++) if (y[j] > y[best]) best = j;
  D.label(ctx, 'answer', 20, 248); D.text(ctx, k === plan.steps.length ? `${best}` : '…', 20, 282, { size: 28, bold: true, color: D.C.acc }); D.text(ctx, `the picture is labelled ${N.labels[env.params.image]}`, 20, 304, { color: D.C.mut });
  D.text(ctx, 'Weights point into the file.', 20, 346, { color: D.C.mut }); D.text(ctx, 'The other buffers are made once', 20, 362, { color: D.C.mut }); D.text(ctx, 'and reused by every request.', 20, 378, { color: D.C.mut });
};
