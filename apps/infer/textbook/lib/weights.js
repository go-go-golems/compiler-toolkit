// lib/weights.js: recipes prepare their weights when the engine is built. Here the same is said as kernels, so that an engine file
// can hold the original weights and prepare them when it is loaded. For Chapter 15.
const C = require('book:lib/conv'), N = require('book:lib/notation');
const literal = (G) => ({ literals: { G: C.mat(G) } });
//#region how
// by the name that the prepared weights have in the recipe. w: the
// original ones, shape: that of the result
const HOW = {
  // channels last: the same numbers in another order
  wt: () => [{ text: 'wt[i,j,c,d] = w[d,c,i,j]' }],
  // a packed matrix product: tiles of C columns
  packed: ([tiles, rows, C]) =>
    [{ text: `packed[t,k,j] = w[k,${C}*t+j]` }],
  // Winograd's method: G along the columns, then along the rows
  gw: ([t], order) => { const { G } = C.WINOGRAD[t - 2]; return [
    { text: 'g[r,d,c,j] = sum(i) G[r,i] * w[d,c,i,j]', ...literal(G),
      schedule: 'd c j r:unroll i:unroll' },
    { text: `gw[${order}] = sum(j) G[s,j] * g[r,d,c,j]`, ...literal(G),
      schedule: `r ${order.slice(4).replace(',', ' ')}`
        + ' s:unroll j:unroll' }]; },
};
//#endregion
/** how the constant `name` of a recipe is made: { of, temps, parts }, or null if it is just a constant */
function made(kernel, recipe, name) {
  const k = kernel.origin ?? kernel, shape = recipe.consts[name].shape; if (!HOW[name]) return null; const w = N.reads(kernel.d.sum.x).map((e) => e.buf).find((b) => kernel.ins[b]?.is?.('weight') && kernel.ins[b].value.data.length > 1), order = name === 'gw' ? (recipe.parts.some((p) => p.text?.includes('gw[r,s,c,d]')) ? 'r,s,c,d' : 'r,s,d,c') : null, W = kernel.ins[w].value.shape;
  return { of: w, value: kernel.ins[w], shape, temps: name === 'gw' ? { g: [shape[0], W[0], W[1], 3] } : {}, parts: HOW[name](shape, order) };
}
module.exports = { HOW, made };
