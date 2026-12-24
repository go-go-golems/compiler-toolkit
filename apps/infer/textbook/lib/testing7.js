// lib/testing7.js: random networks, compiled with merged kernels and compared with the interpreter.
const { randomNet } = require('book:lib/testing4'), { interpret, resultOf } = require('book:lib/ir4'), R = require('book:lib/rewrite'), { build } = require('book:lib/engine7');
// the largest difference, as a share of the largest number on the way; null: the network has an operation without loops
function compare(seed, options) {
  const { fn, x } = randomNet(seed); fn.apply(R.optimize); if (!fn.values().some((v) => !v.is('ret') && !v.is('weight') && !v.is('reshape') && !fn.params.includes(v)) || fn.values().some((v) => v.is('norm'))) return null;
  const all = interpret(fn, [x]), want = all.get(resultOf(fn)).data; let top = 1; for (const t of all.values()) for (const v of t.data) top = Math.max(top, Math.abs(v)); const run = build(fn, options), y = run(x.data); return { distance: want.reduce((m, v, i) => Math.max(m, Number.isFinite(y[i]) ? Math.abs(v - y[i]) : Infinity), 0) / top, kernels: run.kernels.length, run };
}
function hunt(tries, options, from = 1) { let done = 0, kernels = 0; for (let seed = from; seed < from + tries; seed++) { let r; try { r = compare(seed, options); } catch (e) { return { seed, message: e.message }; } if (!r) continue; done++; kernels += r.kernels; if (!(r.distance <= 1e-5)) return { seed, message: `differs by ${r.distance}`, r }; } return { seed: null, done, kernels }; }
module.exports = { compare, hunt };
