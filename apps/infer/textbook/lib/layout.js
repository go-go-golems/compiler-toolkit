// lib/layout.js: kernels in other memory layouts, and the kernels that convert between layouts.
const N = require('book:lib/notation'), L = require('book:lib/lin'), F = require('book:lib/fuse'), C = require('book:lib/conv'), { size } = require('book:lib/tensor');
//#region permute
// pictures are [n, c, r, s]. first: in this order in memory.
// last: channels at the end
const LAST = [0, 2, 3, 1];
const permute = (a, layout) =>
  (layout === 'last' ? LAST.map((d) => a[d]) : a);
// the same kernel with some of its buffers stored in another order:
// only the order of the indices changes
function stored(kernel, layouts) {
  const d = F.mapReads(kernel.d, (e) =>
    ({ ...e, index: permute(e.index, layouts[e.buf]) }));
  d.vars = permute(d.vars, layouts.y);
  const shapes = Object.fromEntries(Object.entries(kernel.shapes)
    .map(([n, s]) => [n, permute(s, layouts[n])]));
  return { ...kernel, d, shapes, text: N.print(d), layouts };
}
//#endregion
// which inputs of a kernel are pictures: tensors with four dimensions that are not weights
const pictures = (k) => Object.keys(k.ins).filter((n) => k.shapes[n].length === 4 && !k.ins[n].is?.('weight')), isPicture = (k) => k.heavy?.is('conv');
//#region lastKernels
// a convolution whose pictures are all stored with the channels last.
// kernel: as stored() returns it
const directLast = ({ Q = 4, D = 8 } = {}) => (k) => {
  const f = C.facts(k.origin ?? k);
  if (!f) return null;
  const { a, H, V, C: c, stride: s, pad } = f;
  const row = `${s}*p+i-${pad}`, col = `${s}*q+j-${pad}`;
  return {
    consts: { wt: { shape: [H, V, c, f.D], data: C.reordered(f.W) } },
    parts: [{ d: withSum(k, `sum(i,j,c) ${a}[n,${row},${col},c]`
        + ' * wt[i,j,c,d]'),
      schedule: `n p qq:${Q} dd:${D} i j c q:unroll d:vector` }],
  };
};
// Winograd's method with vectors over the channels in every step
const winogradLast = (m) => (k) => {
  const f = C.facts(k.origin ?? k);
  if (!f || f.H !== 3 || f.V !== 3 || f.stride > 1 || f.n > 1) return null;
  const { B, G, A } = C.WINOGRAD[m], t = m + 2, { a, D, pad } = f;
  const TP = Math.ceil(f.P / m), TQ = Math.ceil(f.Q / m), T = TP * TQ;
  const unroll = 'i:unroll c:vector';
  return {
    consts: { gw: C.swapped(C.transformed(f.W, G)) },
    temps: { v: [TP, t, m * TQ + 2, f.C], u: [t, t, TP, TQ, f.C],
      x: [t, t, TP, TQ, D], z: [TP, m, t, TQ, D] },
    parts: [
      { text: `v[p,r,q,c] = sum(i) B[r,i] * ${a}[0,${m}*p+i-${pad},q-${pad},c]`,
        literals: { B: C.mat(B) }, schedule: `p q cc:4 r:unroll ${unroll}` },
      { text: `u[r,s,p,q,c] = sum(i) B[s,i] * v[p,r,${m}*q+i,c]`,
        literals: { B: C.mat(B) }, schedule: `p r q cc:4 s:unroll ${unroll}` },
      { text: 'x[r,s,t,d] = sum(c) u[r,s,t,c] * gw[r,s,c,d]',
        shapes: { u: [t, t, T, f.C], x: [t, t, T, D] },
        schedule: 'r s tt:2 dd:16 c t:unroll d:vector' },
      { text: 'z[p,k,s,q,d] = sum(r) A[k,r] * x[r,s,p,q,d]',
        literals: { A: C.mat(A) },
        schedule: 'p s q dd:4 k:unroll r:unroll d:vector' },
      { d: withSum(k, `sum(s) E[s,q%${m}] * z[p,s,q/${m},d]`),
        literals: { E: C.mat(A[0].map((_, s) => A.map((r) => r[s]))) },
        shapes: { z: [m * TP, t, TQ, D] },
        schedule: `n p qq:${m} dd:4 q:unroll s:unroll d:vector` }],
  };
};
//#endregion
const withSum = (k, sum) => { const t = N.parse(`y[n,p,q,d] = ${sum}`); return { ...k.d, sum: t.sum }; };
//#region convert
// copy a picture from one layout to the other
const convert = ([n, C, R, S], to) => (to === 'last'
  ? { text: 'y[n,r,s,c] = a[n,c,r,s]', shapes: { y: [n, R, S, C],
    a: [n, C, R, S] }, schedule: 'n cc:4 r s c:unroll' }
  : { text: 'y[n,c,r,s] = a[n,r,s,c]', shapes: { y: [n, C, R, S],
    a: [n, R, S, C] }, schedule: 'n cc:4 r ss:4 c:unroll s:vector' });
//#endregion
module.exports = { LAST, permute, stored, pictures, isPicture, directLast, winogradLast, convert };
