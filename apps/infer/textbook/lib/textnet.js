// lib/textnet.js: the third network in the compiler's own form: characters in (as rows of 64 numbers), scores for the next character out.
const I = require('book:lib/ir4'), N = require('book:lib/notation'), X = require('book:lib/text'), { size } = require('book:lib/tensor'); const { Net, MEANING, TYPE } = I;
// four more operations. bmm: a matrix product for each index of the first dimension. mask: numbers that belong to a later place become 0
Net.op('sqrt', { args: 1 }).op('bmm', { args: 2 }).op('mask', { args: 2 }).op('total', { args: 1 });
//#region meaning
MEANING.sqrt = ([a]) => I.fill(a.shape, (i) => Math.sqrt(I.at(a, i)));
MEANING.bmm = ([a, b]) => I.fill([a.shape[0], a.shape[1], b.shape[2]],
  ([h, i, j]) => {
    let sum = 0;
    for (let k = 0; k < b.shape[1]; k++)
      sum += I.at(a, [h, i, k]) * I.at(b, [h, k, j]);
    return sum;
  });
// place i may look at the places 0 to i, not at later ones
MEANING.mask = ([a]) => I.fill(a.shape,
  ([h, i, j]) => (j <= i ? I.at(a, [h, i, j]) : 0));
// the sum over the last dimension, which becomes 1
MEANING.total = ([a]) => I.fill([...a.shape.slice(0, -1), 1], (i) => {
  let sum = 0;
  for (let k = 0; k < a.shape.at(-1); k++)
    sum += I.at(a, [...i.slice(0, -1), k]);
  return sum;
});
//#endregion
const { reshape } = TYPE, { reshape: moved } = MEANING, left = (a, shape) => shape.map((d) => (d === -1 ? -size(a) / size(shape) : d)); TYPE.reshape = ([a], { shape }) => reshape([a], { shape: left(a, shape) }); MEANING.reshape = ([a], { shape }) => moved([a], { shape: left(a.shape, shape) });
const refuse = (t) => { throw new Error(t); }; TYPE.sqrt = ([a]) => a; TYPE.bmm = ([a, b]) => (a.length === 3 && b.length === 3 && a[0] === b[0] && a[2] === b[1] ? [a[0], a[1], b[2]] : refuse(`cannot multiply [${a}] by [${b}]`)); TYPE.mask = ([a, m]) => (a.length === 3 && a[1] === a[2] && size(m) === 2 * X.N - 1 ? a : refuse(`no mask for [${a}]`)); TYPE.total = ([a]) => [...a.slice(0, -1), 1];
N.MORE.sqrt = ([a], y, _, I2) => { const v = I2(y.length); return `y[${v}] = sqrt(a[${a.map((n, d) => (n === 1 ? '0' : v[d]))}])`; };
N.MORE.bmm = () => 'y[i,j,l] = sum(k) a[i,j,k] * b[i,k,l]';
N.MORE.mask = () => `y[i,j,l] = a[i,j,l] * b[l-j+${X.N - 1}]`;
N.MORE.total = ([a], y, _, I2) => { const v = I2(y.length); return `y[${v}] = sum(k) a[${v.slice(0, -1)},k]`; };
// 1 up to the diagonal, 0 after it, as one row that is read at column − row
const MASK = { shape: [2 * X.N - 1], data: Float32Array.from({ length: 2 * X.N - 1 }, (_, d) => (d < X.N ? 1 : 0)) }, scalar = (v) => ({ shape: [1], data: Float32Array.of(v) });
//#region network
// T: how many characters. cache is for Chapter 19
function network(T = X.N) {
  const W = X.weights(), { D, H } = X, E = D / H;
  const fn = Net.module().fn('text', ['x'], (b, x) => {
    const w = (n) => b.weight({ value: W[n] }).named(n);
    const num = (v) => b.weight({ value: scalar(v) });
    // every row: subtract its mean, divide by its spread
    const normalize = (x, g, shift) => {
      const mean = b.mul(b.total(x), num(1 / D)), c = b.sub(x, mean);
      const spread = b.mul(b.total(b.mul(c, c)), num(1 / D));
      return b.add(b.mul(b.div(c, b.sqrt(b.add(spread, num(1e-5)))),
        w(g)), w(shift));
    };
    // the 64 numbers of a row as 4 heads with 16 numbers each
    const heads = (x) => b.transpose(
      b.reshape(x, { shape: [-1, H, E] }), { perm: [1, 0, 2] });
    for (let l = 0; l < X.L; l++) {
      const p = (n) => w(`b${l}_${n}`), n = normalize(x, `b${l}_n1_g`,
        `b${l}_n1_b`);
      const q = heads(b.matmul(n, p('q'))), k = heads(b.matmul(n, p('k')));
      const v = heads(b.matmul(n, p('v')));
      // how well does the question of each place fit the others?
      const fit = b.mul(b.bmm(q, b.transpose(k, { perm: [0, 2, 1] })),
        num(1 / Math.sqrt(E)));
      const e = b.mask(b.exp(fit), b.weight({ value: MASK }));
      const share = b.div(e, b.total(e));         // each row sums to 1
      const mixed = b.reshape(b.transpose(b.bmm(share, v),
        { perm: [1, 0, 2] }), { shape: [-1, D] });
      x = b.add(x, b.matmul(mixed, p('o')));
      const m = normalize(x, `b${l}_n2_g`, `b${l}_n2_b`);
      const f = b.relu(b.add(b.matmul(m, p('f')), p('f_b')));
      x = b.add(x, b.add(b.matmul(f, p('g')), p('g_b')));
    }
    b.ret(b.matmul(normalize(x, 'n_g', 'n_b'), w('out')));
  });
  fn.meta = { inputs: [[T, D]], output: [T, X.V] };
  return fn;
}
//#endregion
module.exports = { network, MASK };
