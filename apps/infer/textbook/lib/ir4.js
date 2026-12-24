// lib/ir4.js: the IR of Chapter 3 with the operations the second network needs, for tensors with any number of dimensions.
// As before, every operation has a type rule and a meaning, and the meanings share no code with the kernels.
const { tk } = require('book:lib/ctk');
const { size, tensor } = require('book:lib/tensor');
const { broadcast, same, resultOf } = require('book:lib/ir');
//#region Net
const Net = tk.ir('net').use(tk.frag.cfg)
  .op('weight', { attrs: { value: 'any' } })
  .op('matmul', { args: 2 })
  .op('add', { args: 2 }).op('sub', { args: 2 })
  .op('mul', { args: 2 }).op('div', { args: 2 })
  .op('relu', { args: 1 }).op('exp', { args: 1 })
  .op('transpose', { args: 1, attrs: { perm: 'any' } })
  .op('reshape', { args: 1, attrs: { shape: 'any' } })
  .op('mean', { args: 1, attrs: { axes: 'any' } })
  .op('conv', { args: 2, attrs: { stride: 'int', pad: 'int' } })
  .op('norm', { args: 5, attrs: { eps: 'num' } });
//#endregion
//#region helpers
// call visit(index) for every index of a tensor of this shape
function each(shape, visit, index = []) {
  if (index.length === shape.length) return visit(index);
  for (let i = 0; i < shape[index.length]; i++)
    each(shape, visit, [...index, i]);
}
// the element of t at this index; lengths of 1 and missing ones repeat
function at(t, index) {
  let p = 0;
  t.shape.forEach((n, d) => {
    const i = index[index.length - t.shape.length + d];
    p = p * n + (n === 1 ? 0 : i);
  });
  return t.data[p];
}
function fill(shape, element) {
  const t = tensor(shape); let p = 0;
  each(shape, (index) => { t.data[p++] = element(index); });
  return t;
}
const both = (f) => ([a, b]) => fill(broadcast(a.shape, b.shape),
  (i) => f(at(a, i), at(b, i)));
const one = (f) => ([a]) => fill(a.shape, (i) => f(at(a, i)));
//#endregion
// one element of a 4-dimensional tensor, zero outside its rows and columns
const cell = (t, a, b, c, d) => { const [, B, C, D] = t.shape; return c < 0 || d < 0 || c >= C || d >= D ? 0 : t.data[((a * B + b) * C + c) * D + d]; };
//#region conv
// y[n, d, p, q]: the C × H × V numbers of W for output channel d,
// laid over x with the corner at row p·stride − pad
function conv([x, W], { stride, pad }) {
  const [D, C, H, V] = W.shape;
  return fill(TYPE.conv([x.shape, W.shape], { stride, pad }),
    ([n, d, p, q]) => {
      let sum = 0;
      for (let c = 0; c < C; c++)
        for (let i = 0; i < H; i++)
          for (let j = 0; j < V; j++)
            sum += cell(W, d, c, i, j) *
              cell(x, n, c, p * stride - pad + i, q * stride - pad + j);
      return sum;
    });
}
//#endregion
//#region meaning
const MEANING = {
  weight: (_, { value }) => value,
  add: both((p, q) => p + q), sub: both((p, q) => p - q),
  mul: both((p, q) => p * q), div: both((p, q) => p / q),
  relu: one((p) => Math.max(0, p)), exp: one(Math.exp),
  // element [i, j, k] of the result is element [.., i, .., j ..] of a
  transpose: ([a], { perm }) => fill(perm.map((d) => a.shape[d]),
    (i) => at(a, a.shape.map((_, d) => i[perm.indexOf(d)]))),
  reshape: ([a], { shape }) => tensor(shape, a.data),
  matmul: ([a, b]) => fill([...a.shape.slice(0, -1), b.shape[1]],
    (i) => {
      const row = i.slice(0, -1), j = i[i.length - 1]; let sum = 0;
      for (let k = 0; k < b.shape[0]; k++)
        sum += at(a, [...row, k]) * at(b, [k, j]);
      return sum;
    }),
  mean: ([a], { axes }) => {
    const sum = new Map(); let n = 1; axes.forEach((d) => { n *= a.shape[d]; });
    each(a.shape, (i) => {
      const k = i.filter((_, d) => !axes.includes(d)).join();
      sum.set(k, (sum.get(k) ?? 0) + at(a, i));
    });
    return fill(TYPE.mean([a.shape], { axes }), (i) => sum.get(i.join()) / n);
  },
  conv,
  // subtract the mean of the channel, divide by its spread, then
  // scale and shift by two trained numbers per channel
  norm: ([x, scale, shift, mean, variance], { eps }) => fill(x.shape,
    (i) => (at(x, i) - mean.data[i[1]])
      / Math.sqrt(variance.data[i[1]] + eps)
      * scale.data[i[1]] + shift.data[i[1]]),
};
//#endregion
//#region type
const refuse = (why) => { throw new Error(why); };
const pair = (name) => ([a, b]) =>
  broadcast(a, b) ?? refuse(`cannot ${name} [${a}] and [${b}]`);
const TYPE = {
  weight: (_, { value }) => value.shape,
  add: pair('add'), sub: pair('subtract'),
  mul: pair('multiply'), div: pair('divide'),
  relu: ([a]) => a, exp: ([a]) => a,
  transpose: ([a], { perm }) =>
    perm.length === a.length && perm.every((_, d) => perm.includes(d))
      ? perm.map((d) => a[d]) : refuse(`[${perm}] does not order [${a}]`),
  reshape: ([a], { shape }) => size(shape) === size(a)
    ? shape : refuse(`cannot make [${shape}] of [${a}]`),
  matmul: ([a, b]) => b.length === 2 && a[a.length - 1] === b[0]
    ? [...a.slice(0, -1), b[1]]
    : refuse(`cannot multiply [${a}] by [${b}]`),
  mean: ([a], { axes }) => axes.every((d) => d < a.length)
    ? a.filter((_, d) => !axes.includes(d))
    : refuse(`[${a}] has no dimension ${Math.max(...axes)}`),
  conv: ([x, W], { stride, pad }) => {
    if (x.length !== 4 || W.length !== 4 || x[1] !== W[1])
      refuse(`cannot apply [${W}] to [${x}]`);
    const fit = (n, k) => Math.floor((n + 2 * pad - k) / stride) + 1;
    return [x[0], W[0], fit(x[2], W[2]), fit(x[3], W[3])];
  },
  norm: ([x, ...rest]) => rest.every((s) => size(s) === x[1])
    ? x : refuse(`one number per channel is needed for [${x}]`),
};
//#endregion
//#region shapeOf
// the shape of a value, computed from its definition when asked
const known = new WeakMap();
function shapeOf(v) {
  if (!known.has(v)) {
    const p = v.fn.params.indexOf(v);
    known.set(v, p >= 0 ? v.fn.meta.inputs[p]
      : TYPE[v.kind](v.args.map(shapeOf), v.attrs));
  }
  return known.get(v);
}
//#endregion
function inferTypes(fn) {
  const types = new Map(); fn.params.forEach((p, i) => types.set(p, fn.meta.inputs[i]));
  for (const v of fn.values()) { if (v.is('ret')) continue; try { types.set(v, (TYPE[v.kind] || refuse(`no type rule for ${v.kind}`))(v.args.map((a) => types.get(a)), v.attrs)); } catch (e) { throw new Error(`${v.ref} = ${v.kind}: ${e.message}`); } }
  return types;
}
function verify(fn) {
  fn.apply(tk.std.verifySSA); const types = inferTypes(fn), result = types.get(resultOf(fn));
  if (!same(result, fn.meta.output)) throw new Error(`the result is [${result}], not [${fn.meta.output}]`);
  for (const w of fn.values('weight')) if (w.value.data.length !== size(w.value.shape)) throw new Error(`${w.ref} has ${w.value.data.length} elements`);
  return types;
}
// the type of the elements: 32-bit numbers, unless an operation of a later chapter says otherwise
const ELEMENT = {}, elementOf = (v) => ELEMENT[v.kind]?.(v) ?? 'f32';
const attrText = (v) => Object.entries(v.attrs).filter(([k, x]) => k !== 'value' && k !== 'eps' && x !== null).map(([k, x]) => ` ${k}=${Array.isArray(x) ? `[${x}]` : x}`).join('');
function print(fn, { weights = true, width = 44 } = {}) {
  const types = inferTypes(fn), f32 = (v) => `${elementOf(v)}[${types.get(v).join(', ')}]`;
  const args = (v) => { const a = v.args.map((x) => (!weights && x.is?.('weight') ? 'weight' : x.ref)); return a.length > 3 && !weights ? `${a[0]}, ${a.length - 1} weights` : a.join(', '); };
  const body = fn.values().filter((v) => weights || !v.is('weight')).map((v) => (v.is('ret') ? `  ret ${v.arg(0).ref}` : `  ${v.ref} = ${v.kind} ${args(v)}${attrText(v)}`.trimEnd().padEnd(width) + `: ${f32(v)}`));
  return [`fn ${fn.name}(${fn.params.map((p) => `${p.ref}: ${f32(p)}`).join(', ')}) {`, ...body, '}'].join('\n');
}
function interpret(fn, inputs) {
  const value = new Map(fn.params.map((p, i) => [p, inputs[i]]));
  for (const v of fn.values()) { if (v.is('ret')) break; value.set(v, MEANING[v.kind](v.args.map((a) => value.get(a)), v.attrs)); }
  return value;
}
module.exports = { ELEMENT, elementOf, tk, Net, MEANING, TYPE, each, at, fill, cell, broadcast, same, shapeOf, inferTypes, verify, print, interpret, resultOf, attrText };
