// lib/debug.js: find the mistake in a compiler from the outside. For Chapter 20.
const I = require('book:lib/ir4'), { size } = require('book:lib/tensor');
//#region judge
// an engine against the scores of the reference: how many answers are
// right, how many differ from the reference, and by how much at most
function judge(run, { inputs, labels, scores, n = 10 }) {
  const best = (y, at) => {
    let b = 0;
    for (let j = 1; j < n; j++) if (y[at + j] > y[at + b]) b = j;
    return b;
  };
  let right = 0, changed = 0, far = 0;
  inputs.forEach((x, i) => {
    const y = run(x), answer = best(y, 0);
    if (answer === labels[i]) right++;
    if (answer !== best(scores, n * i)) changed++;
    for (let j = 0; j < n; j++)
      far = Math.max(far, Math.abs(y[j] - scores[n * i + j]));
  });
  return { right, changed, far };
}
//#endregion
const top = (a) => { let m = 0; for (const v of a) m = Math.max(m, Math.abs(v)); return m; };
const apart = (a, b) => { let m = 0; for (let i = 0; i < b.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m / (top(b) || 1); };
//#region layers
// kernel by kernel: how far is each result from the reference? own: a
// kernel gets what the kernels before it have computed. Otherwise it
// gets the right inputs, and shows only its own mistakes
function layers(engine, fn, x, { own = true } = {}) {
  const right = I.interpret(fn, [x]), { memory, place } = engine;
  const at = (v) => new Float32Array(memory.buffer, place.get(v),
    right.get(v).data.length);
  at(fn.params[0]).set(x.data);
  return engine.steps.map((step, i) => {
    const kernel = engine.kernels[i];
    if (!own) for (const v of Object.values(kernel.value))
      if (place.has(v) && v !== kernel.out && !v.is?.('weight'))
        at(v).set(right.get(v).data);
    step.run();
    return { kernel, far: apart(at(kernel.out), right.get(kernel.out).data) };
  });
}
//#endregion
//#region bisect
// steps 1 to n are done in order. bad(k): is it wrong after k steps?
// It is right after 0 and wrong after n. Which step made it wrong?
function bisect(n, bad) {
  let good = 0, wrong = n, tries = 0;
  while (wrong - good > 1) {
    const k = Math.floor((good + wrong) / 2);
    tries++;
    if (bad(k)) wrong = k; else good = k;
  }
  return { step: wrong, tries };
}
//#endregion
//#region cut
// the piece of a graph that computes `out`. Every value in `known` is
// an input of the piece, with the numbers that it had
function cut(fn, out, known) {
  const given = [], shapes = I.inferTypes(fn);
  const piece = I.Net.module().fn('piece',
    [...known.keys()].map((_, i) => `x${i}`), (b, ...params) => {
      const now = new Map([...known.keys()].map((v, i) => [v, params[i]]));
      const build = (v) => {
        if (!now.has(v)) now.set(v, v.is('weight')
          ? b.weight({ value: v.value })
          : b[v.kind](...v.args.map(build), v.attrs));
        return now.get(v);
      };
      b.ret(build(out));
    });
  for (const t of known.values()) given.push(t);
  piece.meta = { inputs: given.map((t) => t.shape),
    output: shapes.get(out) };
  return { piece, inputs: given };
}
//#endregion
//#region reduce
// make a failing graph small. First cut off the end, as long as it
// still fails. Then replace the beginning by numbers
function reduce(fn, x, fails) {
  const values = I.interpret(fn, [x]), [input] = fn.params;
  const inner = fn.values().filter((v) => !v.is('weight') && !v.is('ret'));
  const whole = new Map([[input, x]]);
  const out = inner.find((v) => fails(cut(fn, v, whole)));
  let known = whole, tries = inner.indexOf(out) + 1;
  for (const v of inner.slice(0, inner.indexOf(out)).reverse()) {
    const more = used(fn, out, new Map([...known, [v, values.get(v)]]));
    tries++;
    if (fails(cut(fn, out, more))) known = more;
  }
  return { ...cut(fn, out, known), out, tries };
}
//#endregion
// only the inputs that the piece still needs
function used(fn, out, known) { const need = new Set(), go = (v) => { if (known.has(v)) { need.add(v); return; } if (v.args) v.args.forEach(go); }; go(out); return new Map([...known].filter(([v]) => need.has(v))); }
//#region suspects
// a build is a list of choices. What do all bad ones have in common
// that no good one has?
function suspects(good, bad) {
  const [first, ...rest] = bad;
  return [...new Set(first)].filter((c) =>
    rest.every((b) => b.includes(c)) && !good.some((g) => g.includes(c)));
}
//#endregion
module.exports = { judge, layers, bisect, cut, reduce, suspects, apart, top, size };
