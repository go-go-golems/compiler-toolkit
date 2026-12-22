// lib/tensor.js: the book's tensor, a shape and a flat array of 32-bit floats in row-major order.
//#region tensor
const size = (shape) => shape.reduce((a, b) => a * b, 1);          // how many elements: size([1, 64]) is 64
const tensor = (shape, data = new Float32Array(size(shape)), type = 'f32') => ({ type, shape, data });
//#endregion
const zeros = (shape) => tensor(shape);
const from = (shape, xs) => tensor(shape, Float32Array.from(xs));
const show = (t) => `${t.type}[${t.shape.join(', ')}]`;
// the position of the largest element of row r
const argmax = (t, r = 0) => { const n = t.shape[t.shape.length - 1]; let b = 0; for (let j = 1; j < n; j++) if (t.data[r * n + j] > t.data[r * n + b]) b = j; return b; };
module.exports = { size, tensor, zeros, from, show, argmax };
