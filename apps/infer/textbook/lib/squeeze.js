// lib/squeeze.js: a chain of blocks that press 8 channels into 4 with a filter of 1 × 1 and make 8 of them again with 3 × 3. Its
// kernels disagree about the layout. Weights at random: only the times matter. For Chapter 11.
const I = require('book:lib/ir4'), { randomTensor } = require('book:lib/netlang');
function squeeze(blocks = 3) {
  let seed = 1; const w = (shape) => ({ value: randomTensor(shape, seed++) }), fn = I.Net.module().fn('squeeze', ['x'], (b, x) => { const conv = (v, c, d, f) => b.relu(b.add(b.conv(v, b.weight(w([d, c, f, f])), { stride: 1, pad: (f - 1) / 2 }), b.weight(w([d, 1, 1])))); let v = x; for (let k = 0; k < blocks; k++) v = conv(conv(v, 8, 4, 1), 4, 8, 3); b.ret(v); });
  fn.meta = { inputs: [[1, 8, 32, 32]], output: [1, 8, 32, 32] }; return Object.assign(fn, { x: randomTensor([1, 8, 32, 32], 99) });
}
module.exports = { squeeze };
