// lib/conv.js: several ways to compute one convolution. Each takes a kernel of lib/fuse.js (a convolution with its epilogue) and
// returns a schedule or a recipe for lib/engine7.js, or null if it does not apply.
const N = require('book:lib/notation'), L = require('book:lib/lin'), { mapReads, allReads } = require('book:lib/fuse'), { size } = require('book:lib/tensor');
// what the convolution inside a kernel is: names of the buffers, sizes, step and border
function facts(k) { const v = k.heavy; if (!v?.is('conv')) return null; const name = (x) => Object.keys(k.ins).find((n) => k.ins[n] === x), W = v.arg(1), reads = N.reads(k.d.sum.x), w = reads.find((e) => k.ins[e.buf] === W).buf, a = reads.find((e) => e.buf !== w)?.buf; if (reads.length !== 2) return null; /* a transpose may have been merged into the read of the picture */ const usual = N.parse(`y[n] = a[n,c,${v.stride}*p+i-${v.pad},${v.stride}*q+j-${v.pad}]`).value.index, got = reads.find((e) => e.buf === a).index; if (got.length !== 4 || !got.every((x, i) => L.text(x) === L.text(usual[i]) || (i === 0 && k.shapes[a][0] === 1))) return null; const [, C, R, S] = k.shapes[a], [D, , H, V] = k.shapes[w], [, , P, Q] = k.shapes.y; return { a, w, W: W.value, C, D, H, V, R, S, P, Q, stride: v.stride, pad: v.pad, n: k.shapes[a][0] }; }
// the kernel with its sum replaced by another one: what follows the sum stays as it is
const withSum = (k, sum) => { const t = N.parse(`y[${k.d.vars.join(',')}] = ${sum}`); return { ...k.d, sum: t.sum }; };
// what follows the sum, with the finished sums read from a buffer
const afterSum = (k, text) => { const read = N.parse(`y[n,d,p,q] = ${text}`).value; return { ...k.d, sum: null, value: N.map(k.d.value, (e) => (e.op === 'sum' ? read : null)) }; };
const reordered = (W) => { const [D, C, H, V] = W.shape, o = new Float32Array(W.data.length); let at = 0; for (let i = 0; i < H; i++) for (let j = 0; j < V; j++) for (let c = 0; c < C; c++) for (let d = 0; d < D; d++) o[at++] = W.data[((d * C + c) * H + i) * V + j]; return o; };
//#region direct
const direct = ({ D = 1, Q = 16 } = {}) => (k) => facts(k) &&
  (D > 1 ? `n dd:${D} p qq:${Q} c i j d:unroll q:vector`
    : `n d p qq:${Q} c i j q:vector`);
//#endregion
//#region im2col
const im2col = ({ D = 2, Q = 16 } = {}) => (k) => {
  const f = facts(k);
  if (!f || f.n > 1) return null;
  const { a, w, C, H, V, P, Q: W, stride: s, pad } = f;
  const row = `${s}*p+i-${pad}`, col = `${s}*q+j-${pad}`;
  return {
    temps: { t: [C, H, V, P, W] },
    parts: [
      { text: `t[c,i,j,p,q] = ${a}[0,c,${row},${col}]`,
        schedule: 'c i j p qq:8 q:vector' },
      // now a matrix product: [D, C·H·V] times [C·H·V, P·Q]
      { d: withSum(k, `sum(c,i,j) ${w}[d,c,i,j] * t[c,i,j,p,q]`),
        schedule: `n dd:${D} p qq:${Q} c i j d:unroll q:vector` }],
  };
};
//#endregion
//#region matrices
// the matrices of Winograd's method for filters of 3 and m results
const WINOGRAD = {
  2: { B: [[1, 0, -1, 0], [0, 1, 1, 0], [0, -1, 1, 0], [0, 1, 0, -1]],
    G: [[1, 0, 0], [1/2, 1/2, 1/2], [1/2, -1/2, 1/2], [0, 0, 1]],
    A: [[1, 1, 1, 0], [0, 1, -1, -1]] },
  4: { B: [[4, 0, -5, 0, 1, 0], [0, -4, -4, 1, 1, 0],
      [0, 4, -4, -1, 1, 0], [0, -2, -1, 2, 1, 0],
      [0, 2, -1, -2, 1, 0], [0, 4, 0, -5, 0, 1]],
    G: [[1/4, 0, 0], [-1/6, -1/6, -1/6], [-1/6, 1/6, -1/6],
      [1/24, 1/12, 1/6], [1/24, -1/12, 1/6], [0, 0, 1]],
    A: [[1, 1, 1, 1, 1, 0], [0, 1, -1, 2, -2, 0],
      [0, 1, 1, 4, 4, 0], [0, 1, -1, 8, -8, 1]] },
};
//#endregion
const mat = (rows) => ({ shape: [rows.length, rows[0].length], data: Float32Array.from(rows.flat()) });
//#region weights
// G · w · Gᵀ for every pair of channels, once, when the engine is built
function transformed(W, G) {
  const [D, C] = W.shape, t = G.length, data = [];
  for (const g of G) for (const h of G)
    for (let d = 0; d < D; d++) for (let c = 0; c < C; c++) {
      let sum = 0;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++)
        sum += g[i] * W.data[((d * C + c) * 3 + i) * 3 + j] * h[j];
      data.push(sum);
    }
  return { shape: [t, t, D, C], data: Float32Array.from(data) };
}
//#endregion
//#region winograd
const winograd = (m) => (k) => {
  const f = facts(k);
  if (!f || f.H !== 3 || f.V !== 3 || f.stride > 1 || f.n > 1) return null;
  const { B, G, A } = WINOGRAD[m], t = m + 2, { a, C, D, pad } = f;
  const TP = Math.ceil(f.P / m), TQ = Math.ceil(f.Q / m);
  const T = TP * TQ;                       // tiles
  return {
    consts: { gw: transformed(f.W, G),
      at: mat(A[0].map((_, s) => A.map((row) => row[s]))) },
    temps: { v: [C, TP, t, m * TQ + 2], u: [t, t, C, TP, TQ],
      x: [t, t, D, TP, TQ], z: [D, TP, m, t, TQ] },
    parts: [
      // to the tile: B along the columns, then along the rows
      { text: `v[c,p,r,q] = sum(i) B[r,i] * ${a}[0,c,${m}*p+i-${pad},q-${pad}]`,
        literals: { B: mat(B) },
        schedule: 'c p qq:4 r:unroll i:unroll q:vector' },
      { text: `u[r,s,c,p,q] = sum(j) B[s,j] * v[c,p,r,${m}*q+j]`,
        literals: { B: mat(B) },
        schedule: 'c p r qq:4 s:unroll j:unroll q:vector' },
      // one matrix product for each of the t · t places in a tile
      { text: 'x[r,s,d,t] = sum(c) gw[r,s,d,c] * u[r,s,c,t]',
        shapes: { x: [t, t, D, T], u: [t, t, C, T] },
        schedule: 'r s dd:2 tt:16 c d:unroll t:vector' },
      // and back: A along the columns, then along the rows
      { text: 'z[d,p,k,s,q] = sum(r) A[k,r] * x[r,s,d,p,q]',
        literals: { A: mat(A) },
        schedule: 'd p s qq:4 k:unroll r:unroll q:vector' },
      { d: withSum(k, `sum(s) at[s,q%${m}] * z[d,p,s,q/${m}]`),
        shapes: { z: [D, m * TP, t, TQ] },
        schedule: `n d p qq:${m < 4 ? 4 : m} s q:vector` }],
  };
};
//#endregion
//#region last
// channels last: the channels of one pixel lie together, and vectors
// go over the channels of the result
const channelsLast = ({ Q = 4, D = 8 } = {}) => (k) => {
  const f = facts(k);
  if (!f) return null;
  const { a, w, W, C, H, V, stride: s, pad } = f;
  const row = `${s}*p+i-${pad}`, col = `${s}*q+j-${pad}`;
  return {
    consts: { wt: { shape: [H, V, C, f.D], data: reordered(W) } },
    temps: { t: [f.n, f.R, f.S, C], x: [f.n, f.P, f.Q, f.D] },
    parts: [
      { text: `t[n,r,s,c] = ${a}[n,c,r,s]`, schedule: 'n cc:4 r s c:unroll' },
      { text: `x[n,p,q,d] = sum(i,j,c) t[n,${row},${col},c] * wt[i,j,c,d]`,
        schedule: `n p qq:${Q} dd:${D} i j c q:unroll d:vector` },
      // back to the usual order, with the epilogue
      { d: afterSum(k, 'x[n,p,q,d]'), schedule: 'n dd:4 p qq:4 d:unroll q:vector' }],
  };
};
//#endregion
const swapped = ({ shape: [t, u, D, C], data }) => { const o = new Float32Array(data.length); for (let k = 0; k < t * u; k++) for (let d = 0; d < D; d++) for (let c = 0; c < C; c++) o[(k * C + c) * D + d] = data[(k * D + d) * C + c]; return { shape: [t, u, C, D], data: o }; };
module.exports = { swapped, afterSum, reordered, facts, direct, im2col, winograd, channelsLast, WINOGRAD, transformed, withSum, mat };
