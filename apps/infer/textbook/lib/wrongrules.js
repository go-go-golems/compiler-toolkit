// lib/wrongrules.js: rules that look right and are not. Chapter 4 and its sketch hunt them with random networks.
const { tk, Net, shapeOf } = require('book:lib/ir4'), { tensor, size } = require('book:lib/tensor');
const one = (r) => tk.pass('wrong').rules(r), sums = (W) => { const [D, C, H, V] = W.shape, n = C * H * V; return tensor([D, 1, 1], Float32Array.from({ length: D }, (_, d) => { let s = 0; for (let i = 0; i < n; i++) s += W.data[d * n + i]; return s; })); };
const WRONG = {
//#region wrong
  'add-past-conv': one(tk.rules('wrong', Net)
    // (x + c) filtered by W is x filtered by W, plus c times the
    // sum of the filter: true, as long as …
    .rule('add-past-conv')
    .match('y@conv(a@add(x, c@weight), W@weight)')
    .when(({ c }) => size(c.value.shape) === 1)
    .to(({ y, x, c, W }, b) => b.add(
      b.conv(x, W, { stride: y.stride, pad: y.pad }),
      b.mul(b.weight({ value: sums(W.value) }), c)))),
//#endregion
  'add-zero': one(tk.rules('wrong', Net).rule('add-zero').match('sub(x, y)').when(({ x, y }) => x === y || (y.is('weight') && y.value.data.every((v) => Math.abs(v) < 0.4))).to(({ x }) => x)),
  'transpose-past-add': one(tk.rules('wrong', Net).rule('transpose-past-add').match('add(t@transpose(x), c@weight)').to(({ t, x, c }, b) => b.transpose(b.add(x, c), { perm: t.perm }))),
  'mul-into-matmul, first version': one(tk.rules('wrong', Net).rule('mul-into-matmul').match('mul(y@matmul(x, W@weight), g@weight)').when(({ y, W, g }) => y.uses.length === 1 && (size(g.value.shape) === 1 || `${g.value.shape}` === `${W.value.shape[1]}`)).to(({ x, W, g }, b) => b.matmul(x, b.mul(W, g)))),
};
module.exports = { WRONG };
