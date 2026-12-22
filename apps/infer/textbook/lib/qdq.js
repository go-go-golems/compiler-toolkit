// lib/qdq.js: from a network with quantize and dequantize to kernels on whole numbers.
const Q = require('book:lib/quant'), I = require('book:lib/ir4'), F = require('book:lib/fuse'), N = require('book:lib/notation'), R = require('book:lib/rewrite'), { tensor, size } = require('book:lib/tensor');
const { tk, Net } = I;
//#region moves
// quantize and dequantize commute with operations that only move
// numbers, and with relu, because the scale is positive
const whole = ({ d }) => d.axis === null;     // one scale for all
const moves = tk.rules('moves', Net)
  .rule('transpose-first').match('t@transpose(d@dequantize(q, s))')
    .when(whole)
    .to(({ t, q, s }, b) => b.dequantize(
      b.transpose(q, { perm: t.perm }), s, { axis: null }))
  .rule('reshape-first').match('r@reshape(d@dequantize(q, s))')
    .when(whole)
    .to(({ r, q, s }, b) => b.dequantize(
      b.reshape(q, { shape: r.shape }), s, { axis: null }))
  .rule('relu-first').match('relu(d@dequantize(q, s))')
    .to(({ d, q, s }, b) =>
      b.dequantize(b.relu(q), s, { axis: d.axis }));
//#endregion
//#region constants
// weights are quantized once, when the engine is built
const constants = tk.rules('constants', Net)
  .rule('quantize-weight').match('q@quantize(w@weight, s@weight)')
    .to(({ q, w, s }, b) => {
      const { shape, data } = I.MEANING.quantize(
        [w.value, s.value], { bits: q.bits, axis: q.axis });
      return b.weight({ value: tensor(shape, Int8Array.from(data)) });
    });
//#endregion
//#region pull
// sum(x · s) = sum(x) · s, if s does not depend on what is added up
function pull(d) {
  if (!d.sum) return d;
  const factors = (e) => (e.op === 'mul'
    ? N.kids(e).flatMap(factors) : [e]);
  const depends = (e) => N.reads(e).some((r) => r.index.some((x) =>
    d.sum.over.some((v) => v in x.t)));
  const all = factors(d.sum.x), inside = all.filter(depends);
  const outside = all.filter((e) => !depends(e));
  if (!outside.length || !inside.length) return d;
  const times = (a, b) => ({ op: 'mul', a, b });
  return { ...d, sum: { ...d.sum, x: inside.reduce(times) },
    value: N.map(d.value, (e) => (e.op === 'sum'
      ? times(e, outside.reduce(times)) : null)) };
}
//#endregion
//#region scaled
// e · by, with the factor moved to the constants inside e
const isZero = (e) => e.op === 'num' && e.v === 0;
function scaled(e, by, constant) {
  const go = (x) => scaled(x, by, constant);
  if (constant(e)) return { op: 'mul', a: e, b: by };
  if (e.op === 'mul') {
    const [a, b] = constant(e.a) ? [e.b, e.a] : [e.a, e.b];
    if (constant(b)) return { op: 'mul', a, b: go(b) };
  }
  if (e.op === 'add') return { ...e, a: go(e.a), b: go(e.b) };
  if (e.op === 'max' && isZero(e.b)) return { ...e, a: go(e.a) };
  return { op: 'mul', a: e, b: by };
}
//#endregion
//#region integers
// the kernels: every reader of a dequantized value does the
// multiplication itself; then the usual fusion, which makes a
// quantize the last thing that its producer does
function integerKernels(fn) {
  const all = F.kernelsOf(fn);
  const list = copyInto(all, (v) => v.is('dequantize'));
  const merged = F.fuse(list, F.POLICY.once);
  return keep(merged, merged.map((k) =>
    combine({ ...k, d: pull(k.d) })));
}
//#endregion
// the constants of a kernel: every part that reads only weights and depends on at most one index becomes one table
let made = 0; const F32 = Math.fround;
function combine(k) {
  const isConst = (e) => e.op !== 'sum' && N.reads(e).every((r) => k.value[r.buf].is('weight') && I.elementOf(k.value[r.buf]) === 'f32') && N.kids(e).every(isConst), varsOf = (e) => [...new Set(N.reads(e).flatMap((r) => r.index.flatMap((x) => Object.keys(x.t))))];
  let value = N.map(k.d.value, (e) => (e.op === 'div' && isConst(e.b) ? scaled(e.a, { op: 'div', a: { op: 'num', v: 1 }, b: e.b }, isConst) : null));
  // a rounded number that is not negative needs no lower limit
  const positive = (e) => (e.op === 'max' && isZero(e.b)) || (e.op === 'round' && positive(e.a)) || (e.op === 'min' && e.b.op === 'num' && e.b.v > 0 && positive(e.a));
  value = N.map(value, (e) => (e.op === 'max' && e.b.op === 'num' || e.op === 'max' && e.b.op === 'neg' ? (positive(e.a) ? e.a : null) : null));
  const table = { ...k.table }, vals = { ...k.value }, env = {}, run = (e, at) => { const [a, b] = N.kids(e).map((q) => run(q, at)); switch (e.op) { case 'num': return e.v; case 'neg': return -a; case 'add': return a + b; case 'sub': return a - b; case 'mul': return a * b; case 'div': return a / b; case 'read': { const t = k.value[e.buf].value, s = k.table[e.buf]; return t.data[e.index.reduce((o, x, i) => o * s[i] + x.k + Object.entries(x.t).reduce((q, [v, c]) => q + c * at[v], 0), 0)]; } default: throw new Error(`no constant ${e.op}`); } };
  value = N.map(value, (e) => {
    if (e.op === 'num' || e.op === 'read' || e.op === 'neg' || !isConst(e)) return null; const vs = varsOf(e); if (vs.length > 1 || !N.reads(e).length) return null;
    const n = vs.length ? k.table[k.d.out][k.d.vars.indexOf(vs[0])] : 1, data = Float32Array.from({ length: n }, (_, i) => F32(run(e, { [vs[0]]: i }))), buf = `k${made++}`; table[buf] = vs.length ? [n] : []; vals[buf] = { kind: 'weight', ref: buf, is: (x) => x === 'weight', value: tensor(table[buf], data) };
    return { op: 'read', buf, index: vs.map((v) => ({ k: 0, t: { [v]: 1 } })) };
  });
  return { ...k, d: { ...k.d, value }, table, value: vals };
}
const keep = (from, list) => Object.assign(list, { result: from.result, params: from.params, types: from.types });
// each user gets its own copy of the producers for which wanted(value) holds
function copyInto(kernels, wanted) {
  let list = [...kernels];
  for (const p of kernels) {
    if (p.d.sum || !wanted(p.out) || p.out === kernels.result) continue;
    const users = list.filter((c) => F.readsOf(c, p.out).length), merged = users.map((c) => F.mergeAnywhere(p, c)); if (!users.length || merged.some((m) => !m)) continue;
    list = list.filter((q) => q !== p).map((q) => (users.includes(q) ? merged[users.indexOf(q)] : q));
  }
  return keep(kernels, list);
}
/** the network with whole weights, ready for integerKernels */
const lowering = tk.seq(tk.fixpoint(tk.pass('moves').rules(moves)), tk.pass('constants').rules(constants), tk.std.dce);
function lower(fn) { fn.apply(lowering); Q.verifyElements(fn); return fn; }
module.exports = { moves, constants, pull, scaled, combine, integerKernels, copyInto, lower };
// the schedules: dot where it applies, and by hand elsewhere, along the last dimension that is longer than one
module.exports.byHand = (k) => { const v = k.d.vars, long = [...v].reverse().find((n) => k.shapes.y[v.indexOf(n)] > 1); return require('book:lib/int8').dotSum(k) ?? (k.d.sum || !long ? E7().byHand(k) : [...v.filter((n) => n !== long), `${long}${long}:8`, `${long}:vector`].join(' ')); };
function E7() { return require('book:lib/engine7'); }
