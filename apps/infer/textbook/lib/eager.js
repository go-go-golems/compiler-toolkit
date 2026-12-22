// lib/eager.js: a framework in forty lines. Each operator runs as soon as it is called.
const { size, tensor } = require('book:lib/tensor');
const kernels = require('book:lib/kernels');
const same = (a, b) => a.length === b.length && a.every((n, i) => n === b[i]);
//#region ops
const OPS = {
  matmul: {
    shape(a, b) {
      if (a.length !== 2 || b.length !== 2 || a[1] !== b[0]) throw new Error(`matmul: [${a}] · [${b}]`);
      return [a[0], b[1]];
    },
    kernel: { f32: kernels.matmul },
  },
  add: {
    shape(a, b) {
      if (b.length !== 1 || b[0] !== a[a.length - 1]) throw new Error(`add: [${a}] + [${b}]`);
      return a;
    },
    kernel: { f32: kernels.add },
  },
  relu: { shape: (a) => a, kernel: { f32: kernels.relu } },
};
//#endregion
//#region call
function call(name, ...args) {
  const op = OPS[name];                                    // 1. which operator is this?
  const shape = op.shape(...args.map((a) => a.shape));     // 2. do the shapes fit, and what comes out?
  const kernel = op.kernel[args[0].type];                  // 3. which code handles this element type?
  const out = tensor(shape, new Float32Array(size(shape))); // 4. memory for the result
  kernel(out, ...args);                                    // 5. the arithmetic
  return out;
}
//#endregion
//#region model
function model({ W1, b1, W2, b2 }) {
  return (x) => {
    const h = call('relu', call('add', call('matmul', x, W1), b1));
    return call('add', call('matmul', h, W2), b2);
  };
}
//#endregion
module.exports = { OPS, call, model, same };
