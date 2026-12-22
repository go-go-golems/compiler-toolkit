// lib/faulty.js: two mistakes that a compiler could really contain, one in a kernel and one in a rule. For Chapter 20.
const C = require('book:lib/conv'), R = require('book:lib/rewrite'), { tk, Net, shapeOf } = require('book:lib/ir4'), { byRule } = require('book:lib/rule'), { tensor, size } = require('book:lib/tensor');
//#region typo
// Winograd's method for 4 × 4 results, with a mistyped matrix: one
// of its 24 numbers is 2 and should be 4
const typo = (kernel) => {
  const made = C.winograd(4)(kernel);
  if (!made) return null;
  const { shape, data } = made.consts.at, wrong = data.slice();
  wrong[wrong.indexOf(4)] = 2;
  return { ...made, consts: { ...made.consts, at: tensor(shape, wrong) } };
};
//#endregion
// the rule of Chapter 9, with this kernel wherever it applies
const chooseBad = (k) => (k.heavy?.is('conv') ? typo(k) : null) ?? byRule(k);
//#region rule
// (x + c) filtered by W is x filtered by W, plus c times the sum of
// each filter. The compiler can compute the second part in advance
const past = tk.rules('past', Net).rule('add-past-conv')
  .match('y@conv(r@reshape(add(x, c@weight)), W@weight)')
  .when(({ c }) => size(c.value.shape) === 1)
  .to(({ y, r, x, c, W }, b) => b.add(
    b.conv(b.reshape(x, { shape: r.shape }), W,
      { stride: y.stride, pad: y.pad }),
    b.mul(b.weight({ value: sums(W.value) }), c)));
//#endregion
const sums = (W) => { const [D] = W.shape, n = W.data.length / D; return tensor([D, 1, 1], Float32Array.from({ length: D }, (_, d) => { let s = 0; for (let i = 0; i < n; i++) s += W.data[d * n + i]; return s; })); };
const sets = [...Object.values(R.SETS), past];
// the engine as a function, with whatever its steps do now
const again = (engine) => { const { memory, place, kernels, steps } = engine, x = [...place.keys()][0], y = kernels.at(-1).out, n = shapeOf(y).reduce((a, b) => a * b, 1); return Object.assign((data) => { new Float32Array(memory.buffer, place.get(x), data.length).set(data); for (const s of steps) s.run(); return new Float32Array(memory.buffer, place.get(y), n); }, { ...engine }); };
//#region early
// a memory plan that lets a block die one kernel too early: a later
// result is written over the value that kernel `reader` still needs
function early(engine, victim, writer) {
  const { memory, place, kernels, steps } = engine;
  const view = (k) => new Float32Array(memory.buffer,
    place.get(kernels[k].out), 256);
  const { run } = steps[writer];
  steps[writer].run = () => { run(); view(victim).set(view(writer)); };
  return again(engine);
}
//#endregion
// candidates that were close together when Chapter 10 timed them, in µs: kernel 2, 5, 8 and 9 of the picture network
const CLOSE = { 1: { 'channels last Q=6 D=8': 20.19, 'channels last Q=2 D=16': 20.77 }, 4: { 'channels last Q=2 D=16': 23.70, 'channels last Q=1 D=16': 25.65 }, 7: { 'matmul R=2 C=16 packed=true': 11.49, 'matmul R=3 C=16 packed=false': 11.57, 'matmul R=3 C=16 packed=true': 11.62, 'matmul R=2 C=16 packed=false': 11.74, 'matmul R=1 C=16 packed=false': 12.18 }, 8: { 'matmul R=3 C=16 packed=false': 20.71, 'matmul R=2 C=16 packed=false': 20.91, 'matmul R=3 C=16 packed=true': 21.13, 'matmul R=2 C=16 packed=true': 21.36 } };
const NAMES = { 1: 'convolution 1', 4: 'convolution 4', 7: 'matrix product 1', 8: 'matrix product 2' }, FLAKY = 'matmul R=3 C=16 packed=true';
// one build with a noisy clock: every time is off by a few percent, the fastest wins. The kernel named FLAKY forgets the last 16 weights
function noisy(random, { noise = 0.03 } = {}) { const T = require('book:lib/tuner'), made = {}; for (const [k, list] of Object.entries(CLOSE)) made[k] = Object.entries(list).map(([n, us]) => [n, us * (1 + noise * (random() + random() + random() - 1.5) * 2)]).sort((a, b) => a[1] - b[1])[0][0]; let i = -1; return { made, choices: Object.entries(made).map(([k, n]) => `${NAMES[k]}: ${n}`).concat([...new Set(Object.values(made))]), choose(k) { i++; if (!made[i]) return byRule(k); const { choice } = T.candidates(k).find((c) => c.name === made[i]); if (made[i] !== FLAKY) return choice; const { packed } = choice.consts, data = packed.data.slice(); data.fill(0, data.length - 16); return { ...choice, consts: { ...choice.consts, packed: { ...packed, data } } }; } }; }
module.exports = { typo, chooseBad, sets, past, early, noisy, CLOSE, NAMES, FLAKY };
