// lib/block.js: a small residual block, x → conv → add → relu → conv → add → add x → relu, with quantize and dequantize at chosen
// places. For the pictures of Chapter 13 and its tests.
const I = require('book:lib/ir4'), X = require('book:lib/qdq'), F = require('book:lib/fuse'), N = require('book:lib/notation'), Q = require('book:lib/quant'), { tensor, size } = require('book:lib/tensor'), { rng } = require('book:lib/testing');
const PLACES = ['the input', 'weights of convolution 1', 'after convolution 1', 'after the first relu', 'weights of convolution 2', 'after convolution 2', 'the result'];
function block(on, { C = 8, H = 16, seed = 1 } = {}) {
  const r = rng(seed), some = (shape, f = 1) => tensor(shape, Float32Array.from({ length: size(shape) }, () => (r() - 0.5) * f)), scalar = (v) => tensor([], Float32Array.of(v)), W = [some([C, C, 3, 3], 0.4), some([C, C, 3, 3], 0.4)], B = [some([C, 1, 1], 0.5), some([C, 1, 1], 0.5)];
  const fn = I.Net.module().fn('block', ['x'], (b, x) => {
    const pass = (i, v, s, axis = null) => { if (!on.includes(i)) return v; const w = b.weight({ value: s }); return b.dequantize(b.quantize(v, w, { bits: 8, axis }), w, { axis }); }, weights = (i, w) => pass(i, b.weight({ value: w }), Q.weightScales(w, 0, 8), 0), conv = (v, w) => b.conv(v, w, { stride: 1, pad: 1 });
    const a = pass(0, x, scalar(1 / 127)), u = pass(2, conv(a, weights(1, W[0])), scalar(0.03)), h = pass(3, b.relu(b.add(u, b.weight({ value: B[0] }))), scalar(0.03)), v = pass(5, conv(h, weights(4, W[1])), scalar(0.05));
    b.ret(pass(6, b.relu(b.add(a, b.add(v, b.weight({ value: B[1] })))), scalar(0.05)));
  });
  fn.meta = { inputs: [[1, C, H, H]], output: [1, C, H, H] }; return Object.assign(fn, { x: some([1, C, H, H], 2) });
}
// the kernels that the compiler makes of it
function compiled(on, o) {
  const fn = X.lower(block(on, o)), list = X.integerKernels(fn);
  return { fn, list, kernels: list.map((k) => { const c = F.canonical(k), t = (n) => (n === 'y' ? I.elementOf(k.out) : I.elementOf(c.ins[n])), x = c.d.sum?.x; return { text: c.text, bytes: (t('y') === 'f32' ? 4 : 1) * size(c.shapes.y), y: t('y'), whole: x?.op === 'mul' && x.a.op === 'read' && x.b.op === 'read' && t(x.a.buf) === 'i8' && t(x.b.buf) === 'i8', heavy: Boolean(c.heavy) }; }) };
}
module.exports = { block, compiled, PLACES };
