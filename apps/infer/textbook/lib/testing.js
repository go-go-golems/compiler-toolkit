// lib/testing.js: comparing an engine with the reference interpreter, on networks nobody has to write.
const { Net, verify, interpret, resultOf, broadcast, inferTypes } = require('book:lib/ir');
const { compile, planOf, prepare, kernels } = require('book:lib/engine3');
const { size, tensor } = require('book:lib/tensor');

//#region close
// how far x is from the reference y, as a multiple of what is allowed
const ABS = 1e-5, REL = 1e-5;
function distance(x, y) {
  let worst = 0;
  for (let i = 0; i < y.length; i++) {
    const allowed = ABS + REL * Math.abs(y[i]);
    const d = Math.abs(x[i] - y[i]) / allowed;
    if (!(d <= worst)) worst = d;   // also when d is not a number
  }
  return worst;                          // at most 1: accept
}
//#endregion
// a seeded generator of numbers in [0, 1), so that a failing test can be repeated
const rng = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
//#region randomGraph
function randomGraph(seed, length = 1 + (seed % 6)) {
  const r = rng(seed), int = (n) => Math.floor(r() * n);
  const pick = (xs) => xs[int(xs.length)], dim = () => 1 + int(5);
  const random = (shape) => tensor(shape, Float32Array.from(
    { length: size(shape) }, () => 4 * r() - 2));    // from −2 to 2

  const input = [dim(), dim()];
  const fn = Net.module().fn('random', ['x'], (b, x) => {
    const pool = [[x, input]];     // values made so far, with shapes
    const weight = (shape) => b.weight({ value: random(shape) });
    for (let n = 0; n < length; n++) {
      // one of the last two values, and what to do with it
      const [v, [M, N]] = pick(pool.slice(-2));
      const step =
        pick(['matmul', 'add', 'sum', 'relu', 'transpose']);
      if (step === 'matmul') {
        const K = dim();
        pool.push([b.matmul(v, weight([N, K])), [M, K]]);
      } else if (step === 'add') {       // any shape that broadcasts
        const shape = pick([[N], [1, N], [M, 1], [1, 1], [M, N]]);
        pool.push([b.add(v, weight(shape)), [M, N]]);
      } else if (step === 'sum') {       // two computed values
        const alike = ([, s]) => s[0] === M && s[1] === N;
        const [w] = pick(pool.filter(alike));
        pool.push([b.add(v, w), [M, N]]);
      } else if (step === 'relu') pool.push([b.relu(v), [M, N]]);
      else pool.push([b.transpose(v), [N, M]]);
    }
    b.ret(pool[pool.length - 1][0]);
  });
  fn.meta = { inputs: [input], output: null };
  fn.meta.output = inferTypes(fn).get(resultOf(fn));
  return { fn, x: random(input) };
}
//#endregion
//#region compare
// run both; returns the first value on which they disagree, or null
function compare(fn, x, broken) {
  const want = interpret(fn, [x]);
  const { bufs, plan } = compile(fn, broken)(x);
  const values = [...fn.params, ...fn.values()];
  for (let i = 0; i < plan.buffers.length; i++) {
    const d = distance(bufs[i].data, want.get(values[i]).data);
    if (!(d <= 1)) return { value: values[i], distance: d };
  }
  return null;
}
//#endregion
//#region agrees
// does the engine give the result that the definitions give?
function agrees(fn, x, { plan = planOf, table = kernels } = {}) {
  const want = interpret(fn, [x]).get(resultOf(fn));
  const got = prepare(plan(fn), table)(x.data);
  return distance(got, want.data) <= 1;
}
//#endregion
//#region search
// try random networks until one tells the engine from the reference
function search(broken, { from = 1, tries = 1000 } = {}) {
  for (let seed = from; seed < from + tries; seed++) {
    const { fn, x } = randomGraph(seed);
    if (!agrees(fn, x, broken)) return { seed, fn, x };
  }
  return null;
}
//#endregion
module.exports = { distance, ABS, REL, rng, randomGraph, compare, agrees, search, verify };
