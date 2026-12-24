// lib/chain.js: the choice between two layouts for kernels in a row; the example of §11.2 and §11.3, for figures and sketches.
const EXAMPLE = { t: [[20, 22], [30, 25], [20, 21]], r: 4 };
// best[i][l]: the fastest way through kernels 0 … i that ends in layout l; from[i][l]: the layout before
function chain(t, r) { const best = [t[0].slice()], from = [[null, null]]; for (let i = 1; i < t.length; i++) { best.push([0, 0]); from.push([0, 0]); for (const l of [0, 1]) { const stay = best[i - 1][l], change = best[i - 1][1 - l] + r; best[i][l] = Math.min(stay, change) + t[i][l]; from[i][l] = stay <= change ? l : 1 - l; } } const end = best.at(-1)[0] <= best.at(-1)[1] ? 0 : 1, way = [end]; for (let i = t.length - 1; i > 0; i--) way.unshift(from[i][way[0]]); return { best, from, way, us: best.at(-1)[end] }; }
const cost = (t, r, c) => t.reduce((s, v, i) => s + v[c[i]] + (i && c[i] !== c[i - 1] ? r : 0), 0);
module.exports = { EXAMPLE, chain, cost };
