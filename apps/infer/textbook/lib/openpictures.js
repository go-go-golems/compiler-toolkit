// lib/openpictures.js: the picture network for any number of pictures at once, up to a largest one. For Chapter 17.
const E4 = require('book:lib/engine4'), { readModel } = require('book:lib/onnx4'), P = require('book:lib/pictures'), R = require('book:lib/rewrite'), D = require('book:lib/dims'), O = require('book:lib/openengine'), C = require('book:lib/conv'), { template } = require('book:lib/matmul'), { byHand } = require('book:lib/engine7'); require('book:lib/textnet');
//#region rules
// two more rules for names: the first dimension passes through
Object.assign(D.RULE, {
  conv: ([a, w], { stride, pad }) => [a[0], w[0],
    ...[2, 3].map((i) =>
      Math.floor((a[i] + 2 * pad - w[i]) / stride) + 1)],
  mean: ([a], { axes }) => a.filter((_, i) => !axes.includes(i)),
});
//#endregion
//#region network
// the network of Chapter 4 for up to `most` pictures. Where the file
// says 1 picture, a reshape must say "as many as there are"
function network(most) {
  const fn = E4.importGraph(readModel(P.onnx()).graph);
  fn.meta = { inputs: [[most, 32, 32, 1]], output: [most, 10] };
  fn.apply(R.optimize);
  for (const v of fn.values())
    if (v.is('reshape')) v.attrs.shape = [-1, ...v.attrs.shape.slice(1)];
  fn.dims = D.infer(fn, [[D.T, 32, 32, 1]]);
  return fn;
}
//#endregion
// a workspace whose first dimension is the number of pictures is open too
const opened = (choice, most) => (typeof choice === 'string' || !choice ? { schedule: choice ?? undefined } : { ...choice, temps: Object.fromEntries(Object.entries(choice.temps ?? {}).map(([n, s]) => [n, s[0] === most ? O.named(s, [D.T, ...s.slice(1)]) : s])) });
const choose = (most) => (k) => opened((k.heavy?.is('conv') ? C.channelsLast()(k) : null) ?? (k.heavy?.is('matmul') && k.shapes.y.length > 2 ? template({ R: 2, C: 16, packed: true })(k) : null) ?? byHand(k), most);
const build = (most = 64) => { const fn = network(most); return O.build(fn, { profiles: [{ upTo: most, choose: choose(most) }] }); };
/** run(pictures, T) → scores [T, 10]: O.runner copies rows of `width` numbers, and a picture has 32 · 32 · 1 */
const runner = (engine) => { const e = { ...engine, fn: { meta: { inputs: [[engine.max, 1024]], output: engine.fn.meta.output } } }; return O.runner(e); };
module.exports = { network, build, runner };
