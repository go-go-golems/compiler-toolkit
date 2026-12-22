// lib/ir.js: the book's intermediate representation, on compiler-toolkit. Each operation states its type rule and its
// meaning in one place. The meanings are written for clarity and share no code with the kernels they are used to check.
const { tk } = require('book:lib/ctk');
const { size, tensor, show } = require('book:lib/tensor');
const same = (a, b) => a.length === b.length && a.every((n, i) => n === b[i]);

//#region broadcast
// the shape of a + b, or null: line the shapes up at the right;
// each pair of lengths must be equal, or one of them must be 1
function broadcast(a, b) {
  const n = Math.max(a.length, b.length), out = [];
  for (let i = 1; i <= n; i++) {
    const p = a[a.length - i] ?? 1, q = b[b.length - i] ?? 1;
    if (p !== q && p !== 1 && q !== 1) return null;
    out.unshift(Math.max(p, q));
  }
  return out;
}
//#endregion
//#region helpers
// element (i, j) of t; a length of 1, or a missing one, repeats
function at(t, i, j) {
  const N = t.shape[t.shape.length - 1];           // columns
  const M = t.shape.length === 2 ? t.shape[0] : 1; // rows
  return t.data[(M === 1 ? 0 : i) * N + (N === 1 ? 0 : j)];
}
// a tensor of this shape whose element (i, j) is element(i, j)
function fill([M, N], element) {
  const t = tensor([M, N]);
  for (let i = 0; i < M; i++)
    for (let j = 0; j < N; j++) t.data[i * N + j] = element(i, j);
  return t;
}
//#endregion
//#region meaning
const MEANING = {
  weight: (_, { value }) => value,
  matmul: ([a, b]) => fill([a.shape[0], b.shape[1]], (i, j) => {
    let sum = 0;
    for (let k = 0; k < b.shape[0]; k++)
      sum += at(a, i, k) * at(b, k, j);
    return sum;
  }),
  add: ([a, b]) => fill(broadcast(a.shape, b.shape),
    (i, j) => at(a, i, j) + at(b, i, j)),
  relu: ([a]) => fill(a.shape, (i, j) => Math.max(0, at(a, i, j))),
  transpose: ([a]) => fill([a.shape[1], a.shape[0]],
    (i, j) => at(a, j, i)),
};
//#endregion
//#region type
const refuse = (why) => { throw new Error(why); };
const TYPE = {
  weight: (_, { value }) => value.shape,
  matmul: ([a, b]) =>
    a.length === 2 && b.length === 2 && a[1] === b[0]
      ? [a[0], b[1]] : refuse(`cannot multiply [${a}] by [${b}]`),
  add: ([a, b]) =>
    broadcast(a, b) ?? refuse(`cannot add [${a}] and [${b}]`),
  relu: ([a]) => a,
  transpose: ([a]) => a.length === 2
    ? [a[1], a[0]] : refuse(`cannot transpose [${a}]`),
};
//#endregion
//#region Net
const Net = tk.ir('net').use(tk.frag.cfg)    // functions, and ret
  .op('weight', { attrs: { value: 'any' } })
  .op('matmul', { args: 2 })
  .op('add', { args: 2 })
  .op('relu', { args: 1 })
  .op('transpose', { args: 1 });
//#endregion
//#region inferTypes
function inferTypes(fn) {
  const types = new Map();
  fn.params.forEach((p, i) => types.set(p, fn.meta.inputs[i]));
  for (const v of fn.values()) {
    if (v.is('ret')) continue;
    const args = v.args.map((a) => types.get(a));
    try { types.set(v, TYPE[v.kind](args, v.attrs)); } catch (e) {
      throw new Error(`${v.ref} = ${v.kind}: ${e.message}`);
    }
  }
  return types;
}
//#endregion
//#region verify
function verify(fn) {
  // 1. every value is defined before it is used, and exactly once
  fn.apply(tk.std.verifySSA);
  // 2. every operation accepts the types of its arguments
  const types = inferTypes(fn);
  // 3. the result has the type the network's file declares
  const result = types.get(resultOf(fn));
  if (!same(result, fn.meta.output))
    throw new Error(
      `the result is [${result}], not [${fn.meta.output}]`);
  // 4. every weight has as many elements as its shape says
  for (const w of fn.values('weight'))
    if (w.value.data.length !== size(w.value.shape))
      throw new Error(`${w.ref} has ${w.value.data.length} elements`);
  return types;
}
//#endregion
//#region print
function print(fn) {
  const types = inferTypes(fn), f32 = (v) => `f32[${types.get(v).join(', ')}]`;
  const lines = fn.params.map((p) => `${p.ref}: ${f32(p)}`);
  const body = fn.values().map((v) => v.is('ret') ? `  ret ${v.arg(0).ref}`
    : `  ${v.ref} = ${v.kind} ${v.args.map((a) => a.ref).join(', ')}`
      .trimEnd().padEnd(28) + `: ${f32(v)}`);
  return [`fn ${fn.name}(${lines.join(', ')}) {`, ...body, '}'].join('\n');
}
//#endregion
//#region interpret
// run fn one operation at a time; returns the tensor of every value
function interpret(fn, inputs) {
  const value = new Map(fn.params.map((p, i) => [p, inputs[i]]));
  for (const v of fn.values()) {
    if (v.is('ret')) break;
    const args = v.args.map((a) => value.get(a));
    value.set(v, MEANING[v.kind](args, v.attrs));
  }
  return value;
}
const resultOf = (fn) => fn.values('ret')[0].arg(0);
//#endregion
module.exports = { tk, Net, MEANING, TYPE, broadcast, inferTypes, verify, print, interpret, resultOf, same, at, fill, show };
