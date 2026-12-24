// lib/library.js: the framework of Chapter 18: a library of plain kernels that has an answer for every operator, also for four that our
// compiler does not know. Each is an operation of the IR, so that a graph can contain it.
const I = require('book:lib/ir4'), kernels = require('book:lib/kernels4'), { size, tensor } = require('book:lib/tensor'), { Net, MEANING, TYPE } = I;
Net.op('median', { args: 1 }).op('largest', { args: 1, attrs: { k: 'int' } }).op('maxpool', { args: 1 }).op('hardswish', { args: 1 });
const refuse = (t) => { throw new Error(t); }, four = ([a]) => (a.length === 4 ? a : refuse(`[${a}] is no picture`)); TYPE.median = TYPE.largest = four; TYPE.hardswish = ([a]) => a; TYPE.maxpool = ([[n, c, p, q]]) => (p % 2 || q % 2 ? refuse('odd size') : [n, c, p / 2, q / 2]);
//#region library
const LIBRARY = { ...kernels,
  // every pixel becomes the middle one of the nine around it
  median(out, a) {
    const [, , P, Q] = a.shape, x = a.data, nine = [];
    for (let o = 0; o < x.length; o++) {
      const p = Math.floor(o / Q) % P, q = o % Q;
      for (let i = -1, n = 0; i <= 1; i++)
        for (let j = -1; j <= 1; j++, n++) {
          const inside = p + i >= 0 && p + i < P && q + j >= 0 && q + j < Q;
          nine[n] = inside ? x[o + i * Q + j] : 0;
        }
      out.data[o] = nine.sort((u, v) => u - v)[4];
    }
  },
  // at every pixel, only the k largest channels keep their value
  largest(out, a, { k }) {
    const [N, C, P, Q] = a.shape, m = P * Q, x = a.data, all = [];
    for (let n = 0; n < N; n++) for (let o = 0; o < m; o++) {
      const at = (c) => (n * C + c) * m + o;
      for (let c = 0; c < C; c++) all[c] = x[at(c)];
      const least = all.sort((u, v) => v - u)[k - 1];
      for (let c = 0; c < C; c++)
        out.data[at(c)] = x[at(c)] >= least ? x[at(c)] : 0;
    }
  },
//#endregion
  maxpool(out, a) { const [N, C, P, Q] = a.shape, x = a.data; let o = 0; for (let k = 0; k < N * C; k++) for (let p = 0; p < P; p += 2) for (let q = 0; q < Q; q += 2) { const i = (k * P + p) * Q + q; out.data[o++] = Math.max(x[i], x[i + 1], x[i + Q], x[i + Q + 1]); } },
  hardswish(out, a) { const x = a.data; for (let i = 0; i < x.length; i++) out.data[i] = x[i] * Math.min(6, Math.max(0, x[i] + 3)) / 6; },
};
for (const k of ['median', 'largest', 'maxpool', 'hardswish']) MEANING[k] = ([a], attrs) => { const out = tensor(TYPE[k]([a.shape], attrs)); LIBRARY[k](out, a, attrs); return out; };
module.exports = { LIBRARY };
