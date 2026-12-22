// lib/kernels.js: the arithmetic, and nothing else. A kernel gets its output and its inputs; it allocates nothing and
// checks nothing. f rounds a number to 32 bits, so that every sum is the one a 32-bit float unit computes.
//#region matmul
const f = Math.fround;   // round to a 32-bit number

function matmul(out, a, b) {
  const [M, K] = a.shape, N = b.shape[1];
  const x = a.data, w = b.data, y = out.data;
  for (let i = 0; i < M; i++)
    for (let j = 0; j < N; j++) {
      let sum = 0;
      for (let k = 0; k < K; k++)
        sum = f(sum + f(x[i * K + k] * w[k * N + j]));
      y[i * N + j] = sum;
    }
}
//#endregion
//#region add
// b has one element per column of a: it is added to every row
function add(out, a, b) {
  const x = a.data, c = b.data, y = out.data, n = c.length;
  for (let i = 0; i < y.length; i++) y[i] = x[i] + c[i % n];
}
//#endregion
//#region relu
function relu(out, a) {
  const x = a.data, y = out.data;
  for (let i = 0; i < y.length; i++) y[i] = x[i] > 0 ? x[i] : 0;
}
//#endregion
module.exports = { matmul, add, relu };
