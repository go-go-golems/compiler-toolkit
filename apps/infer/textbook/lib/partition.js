// lib/partition.js: divide a graph between the compiler and a library. For Chapter 18.
const I = require('book:lib/ir4'), N = require('book:lib/notation'), F = require('book:lib/fuse'), E7 = require('book:lib/engine7'), { size, tensor } = require('book:lib/tensor'), { LIBRARY } = require('book:lib/library'), { byRule } = require('book:lib/rule');
// an operation whose result a kernel hands over to somebody outside
I.Net.op('handover', { args: 1 }); I.TYPE.handover = ([a]) => a; I.MEANING.handover = ([a]) => a; N.MORE.handover = ([a], y, _, V) => { const v = V(y.length); return `y[${v}] = a[${v}]`; };
const supported = (v) => v.is('reshape') || Boolean(N.describe(v.kind, v.args.map(I.shapeOf), I.shapeOf(v), v.attrs));
//#region levels
// Even levels are the library, odd ones the compiler. On every path
// the level can only go up, and it does so whenever the side changes
function levels(fn, compiled, lowest = 0) {
  const level = new Map(fn.params.map((p) => [p, lowest]));
  for (const v of fn.values()) {
    if (v.is('weight') || v.is('ret')) continue;
    let l = Math.max(lowest, ...v.args.map((a) => level.get(a) ?? 0));
    if (l % 2 !== (compiled(v) ? 1 : 0)) l++;
    level.set(v, l);
  }
  return level;
}
//#endregion
//#region parts
// one part for each level: its operations, what it needs from others,
// and which of its results others need
function parts(fn, level) {
  const list = [], result = I.resultOf(fn);
  for (const [v, l] of level) {
    if (fn.params.includes(v)) continue;
    const p = (list[l] ??= { level: l, ops: [], ins: new Set() });
    p.ops.push(v);
    for (const a of v.args)
      if (!a.is?.('weight') && level.get(a) !== l || fn.params.includes(a))
        p.ins.add(a);
  }
  const used = new Set(list.flatMap((p) => [...p.ins]).concat(result));
  return list.filter(Boolean).map((p) => ({ ...p, ins: [...p.ins],
    outs: p.ops.filter((v) => used.has(v)) }));
}
//#endregion
// a part as a graph of its own. Every value that leaves it is handed over
function graphOf(part, shapes) {
  const handed = [], fn = I.Net.module().fn(`part${part.level}`, part.ins.map((_, i) => `in${i}`), (b, ...params) => { const now = new Map(part.ins.map((v, i) => [v, params[i]])), get = (a) => { if (!now.has(a)) now.set(a, b.weight({ value: a.value })); return now.get(a); }; for (const v of part.ops) now.set(v, b[v.kind](...v.args.map(get), ...(Object.keys(v.attrs).length ? [v.attrs] : []))); part.outs.forEach((v) => handed.push(b.handover(now.get(v)))); b.ret(handed.at(-1)); });
  fn.meta = { inputs: part.ins.map((v) => shapes(v)), output: shapes(part.outs.at(-1)) }; return { fn, handed };
}
// the two kinds of parts as functions: values in (a Map from value to tensor), values out
function compilePart(part, shapes, { choose = byRule } = {}) {
  const { fn, handed } = graphOf(part, shapes), run = E7.build(fn, { choose }), view = (v) => new Float32Array(run.memory.buffer, run.place.get(v), size(I.inferTypes(fn).get(v))), root = (v) => { const k = run.kernels.find((q) => q.out === v); if (!k) throw new Error('a value is not handed over'); return v; }, ins = part.ins.map((_, i) => { const p = fn.params[i]; if (!run.place.has(p)) throw new Error('an input without a place'); return view(p); }), outs = handed.map((v) => view(root(v))), list = run.steps.map((s) => s.run), result = part.outs.map((v) => tensor(shapes(v)));
  return { compiled: true, part, kernels: run.kernels.length, steps: run.steps, bytes: [...ins, ...outs].reduce((n, a) => n + a.byteLength, 0), run(values) { part.ins.forEach((v, i) => ins[i].set(values.get(v).data)); for (const f of list) f(); part.outs.forEach((v, i) => { result[i].data.set(outs[i]); values.set(v, result[i]); }); } };
}
function libraryPart(part, shapes, library = LIBRARY) { const made = new Map(part.ops.map((v) => [v, v.is('reshape') ? null : tensor(shapes(v))])); return { compiled: false, part, run(values) { for (const v of part.ops) { const args = v.args.map((a) => (a.is?.('weight') ? a.value : values.get(a))); if (v.is('reshape')) { values.set(v, { shape: shapes(v), data: args[0].data }); continue; } library[v.kind](made.get(v), ...args, ...(Object.keys(v.attrs).length ? [v.attrs] : [])); values.set(v, made.get(v)); } } }; }
//#region divide
// the library may begin below the compiler (at 0) or above it (at 2)
const fewest = (fn, compiled) => [0, 1]
  .map((lowest) => parts(fn, levels(fn, compiled, lowest)))
  .reduce((a, b) => (b.length < a.length ? b : a));
// parts of the compiler with fewer than `least` operations are not
// worth it: they go to the library, which may join its neighbours
function divide(fn, compiled, least = 1) {
  const list = fewest(fn, compiled);
  const small = new Set(list.filter((p) => p.level % 2
    && p.ops.length < least).flatMap((p) => p.ops));
  return small.size === 0 ? list
    : fewest(fn, (v) => compiled(v) && !small.has(v));
}
//#endregion
//#region run
// the runtime of a divided network: one part after the other, and a
// table of the values that pass between them
function build(fn, { compiled = supported, least, library, choose } = {}) {
  const types = I.verify(fn), shapes = (v) => types.get(v);
  const list = divide(fn, compiled, least).map((p) => (p.level % 2
    ? compilePart(p, shapes, { choose })
    : libraryPart(p, shapes, library)));
  const [input] = fn.params, result = I.resultOf(fn);
  const run = (data) => {
    const values = new Map([[input, { shape: types.get(input), data }]]);
    for (const p of list) p.run(values);
    return values.get(result).data;
  };
  return Object.assign(run, { parts: list });
}
//#endregion
module.exports = { supported, levels, parts, divide, graphOf, compilePart, libraryPart, build };
