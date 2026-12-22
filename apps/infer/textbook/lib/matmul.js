// lib/matmul.js: matrix products in tiles. A template is a function from sizes to a schedule, or to a recipe if the weights are
// stored in another order.
const { mapReads } = require('book:lib/fuse'), L = require('book:lib/lin'), N = require('book:lib/notation');
//#region pack
// the weights [K, N] as tiles of C columns: tile, row, column in the tile
function pack(b, C) {
  const [K, N] = b.shape, T = Math.ceil(N / C);
  const p = { shape: [T, K, C], data: new Float32Array(T * K * C) };
  for (let k = 0; k < K; k++)
    for (let j = 0; j < N; j++)
      p.data[(Math.floor(j / C) * K + k) * C + j % C] = b.data[k * N + j];
  return p;
}
//#endregion
//#region template
// R rows and C columns of sums in registers; block: that many steps of
// k at a time; packed: read the weights from tiles
function template({ R = 2, C = 16, block = 0, packed = false }) {
  return (kernel) => {
    const { d } = kernel, [row, col] = d.vars.slice(-2);
    const outer = d.vars.slice(0, -2), k = d.sum.over[0];
    const inner = [`${row}${row}:${R}`, k, `${row}:unroll`,
      `${col}:vector`];
    const schedule = [...(block ? [`${k}${k}:${block}`] : []),
      `${col}${col}:${C}`, ...outer, ...inner].join(' ');
    if (!packed) return schedule;
    const w = weightsOf(kernel);            // they are constant
    const read = (e) => (kernel.ins[e.buf] !== w ? e
      : { ...e, buf: 'packed', index: tiled(e.index, C) });
    return { consts: { packed: pack(w.value, C) },
      parts: [{ d: mapReads(d, read), schedule }] };
  };
}
//#endregion
const weightsOf = (k) => k.ins[N.reads(k.d.sum.x).find((e) => k.ins[e.buf].is('weight')).buf];
const tiled = ([k, j], C) => [L.divide('div', j, C, null), k, L.divide('mod', j, C, null)];
const text = (C) => `y[i,j] = sum(k) a[i,k] * p[j/${C},k,j%${C}]`;
module.exports = { pack, template, tiled, text };
