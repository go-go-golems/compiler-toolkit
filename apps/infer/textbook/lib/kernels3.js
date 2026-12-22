// lib/kernels3.js: the kernels of Chapter 1, with an add that broadcasts as the IR defines it, and transpose.
const { matmul, relu } = require('book:lib/kernels');
//#region add
function add(out, a, b) {
  const [M, N] = out.shape, y = out.data;
  // how far to move in a and in b for the next row and the next column
  const step = (t) => {
    const n = t.shape[t.shape.length - 1], m = t.data.length / n;
    return [m === 1 ? 0 : n, n === 1 ? 0 : 1];
  };
  const [ar, ac] = step(a), [br, bc] = step(b);
  for (let i = 0; i < M; i++)
    for (let j = 0; j < N; j++)
      y[i * N + j] = a.data[i * ar + j * ac] + b.data[i * br + j * bc];
}
//#endregion
//#region transpose
function transpose(out, a) {
  const [M, N] = a.shape;
  for (let i = 0; i < M; i++)
    for (let j = 0; j < N; j++) out.data[j * M + i] = a.data[i * N + j];
}
//#endregion
module.exports = { matmul, add, relu, transpose };
