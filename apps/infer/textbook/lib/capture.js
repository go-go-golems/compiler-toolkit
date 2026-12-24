// lib/capture.js: from a function that computes to a graph. For Chapter 18.
const { Net, MEANING, TYPE } = require('book:lib/ir4'), { tensor } = require('book:lib/tensor');
const OPS = ['matmul', 'add', 'sub', 'mul', 'relu', 'mean', 'reshape', 'conv'], known = (a) => (typeof a === 'number' ? tensor([], Float32Array.of(a)) : a);
// the last argument may be a list of attributes: neither a tensor nor a number
const apart = (list) => { const l = list.at(-1); return typeof l === 'object' && !('data' in l) ? [list.slice(0, -1), l] : [list, {}]; };
//#region recorded
// what a function gets instead of a tensor while it is recorded: a
// value of the graph, with a shape, and perhaps with numbers
class Recorded {
  constructor(v, shape, numbers = null) {
    Object.assign(this, { v, shape, numbers });
  }
  get data() {
    if (this.numbers) return this.numbers.data;
    throw new Error('there are no numbers while a graph is recorded');
  }
}
//#endregion
//#region libraries
// the usual library: every function computes
const compute = { more: (t, limit) => t.data[0] > limit };
for (const op of OPS)
  compute[op] = (...list) => {
    const [args, attrs] = apart(list);
    return MEANING[op](args.map(known), attrs);
  };
// the same functions, but each one adds an operation to a graph
function recording(b) {
  const lib = { more: compute.more };
  const input = (a) => (a instanceof Recorded ? a
    : new Recorded(b.weight({ value: known(a) }), known(a).shape, known(a)));
  for (const op of OPS)
    lib[op] = (...list) => {
      const [args, attrs] = apart(list), all = args.map(input);
      const v = b[op](...all.map((a) => a.v), attrs);
      const numbers = all.every((a) => a.numbers)
        ? MEANING[op](all.map((a) => a.numbers), attrs) : null;
      return new Recorded(v, TYPE[op](all.map((a) => a.shape), attrs),
        numbers);
    };
  return lib;
}
//#endregion
//#region record
// run f once and return the graph. x has a shape. If it has numbers
// too, they are carried along, and f may look at them
function record(f, x, change = (lib) => lib) {
  let y;
  const fn = Net.module().fn('captured', ['x'], (b, v) => {
    const numbers = x.data ? x : null;
    y = f(change(recording(b)), new Recorded(v, x.shape, numbers));
    b.ret(y.v);
  });
  fn.meta = { inputs: [x.shape], output: y.shape };
  return fn;
}
//#endregion
//#region version
// f for inputs like x: the questions that f asked, each as a graph of
// its own, the answers it got, and the graph of the result
function version(f, x, build) {
  const guards = [];
  const ask = (lib) => ({ ...lib, more(t, limit) {
    guards.push({ limit, answer: t.data[0] > limit });
    return guards.at(-1).answer;
  } });
  const run = build(record(f, x, ask));
  guards.forEach((g, i) => { g.run = build(record(upTo(f, i), x)); });
  return { shape: x.shape, guards, run };
}
// f again, but it ends at question i and returns what was looked at
const upTo = (f, i) => (lib, x) => {
  let n = 0;
  const stop = { ...lib, more(t, limit) {
    if (n++ === i) throw { found: t };
    return lib.more(t, limit);
  } };
  try { return f(stop, x); } catch (e) {
    if (!e.found) throw e;
    return e.found;
  }
};
//#endregion
//#region capture
// f as a list of versions. The first one whose questions get the same
// answers for x is run. If there is none, a new one is recorded
function capture(f, build) {
  const versions = [];
  const fits = (v, x) => `${v.shape}` === `${x.shape}` && v.guards.every(
    (g) => g.run(x.data)[0] > g.limit === g.answer);
  return Object.assign((x) => {
    let v = versions.find((w) => fits(w, x));
    if (!v) versions.push(v = version(f, x, build));
    return v.run(x.data);
  }, { versions });
}
//#endregion
module.exports = { OPS, Recorded, compute, recording, record, version, capture, apart, known };
