// lib/engine4.js: the compiler of Chapter 3 for the larger IR. A step of the plan now carries the attributes of its
// operation, and a reshape shares the buffer of its argument, since it moves nothing.
const { Net, verify, resultOf, TYPE } = require('book:lib/ir4'), { size, tensor } = require('book:lib/tensor'), kernels = require('book:lib/kernels4');
const { sorted, writeEngine, MAGIC } = require('book:lib/engine2');
//#region importGraph
const IMPORT = {
  MatMul: (b, a) => b.matmul(...a), Add: (b, a) => b.add(...a),
  Sub: (b, a) => b.sub(...a), Div: (b, a) => b.div(...a),
  Mul: (b, a) => b.mul(...a), Relu: (b, a) => b.relu(...a),
  Exp: (b, a) => b.exp(...a),
  Transpose: (b, a, { perm }) => b.transpose(...a, { perm }),
  ReduceMean: (b, [x, axes], { keepdims }) =>
    keepdims === 0 ? b.mean(x, { axes }) : null,
  Conv: (b, a, { strides: [s, t], pads: [p, ...more], group,
    dilations }) =>                  // null: a case we do not support
    s === t && more.every((q) => q === p) && group === 1
      && dilations.every((d) => d === 1)
      ? b.conv(...a, { stride: s, pad: p }) : null,
  BatchNormalization: (b, a, { epsilon }) =>
    b.norm(...a, { eps: epsilon }),
};
//#endregion
function importGraph(graph) {
  const names = graph.inputs.map((v) => v.name), lists = Object.keys(graph.lists || {}), weights = { ...graph.weights, ...Object.fromEntries(lists.map((k) => [k, null])) };
  const fn = Net.module().fn('network', names.map((n) => n.replace(/[^\w]/g, '_')), (b, ...params) => {
    const value = {}; names.forEach((n, i) => { value[n] = params[i]; }); for (const [n, t] of Object.entries(graph.weights)) value[n] = b.weight({ value: t }).named(n.replace(/[^\w]/g, '_')); for (const k of lists) value[k] = graph.lists[k];
    for (const node of sorted({ ...graph, weights }).nodes) { const made = IMPORT[node.op]?.(b, node.inputs.map((t) => value[t]), node.attributes || {}); if (!made) throw new Error(`unsupported: ${node.op} ${node.name ?? ''} ${JSON.stringify(node.attributes)}`); value[node.outputs[0]] = made; }
    b.ret(value[graph.outputs[0].name]);
  });
  fn.meta = { inputs: graph.inputs.map((v) => v.shape), output: graph.outputs[0].shape }; return fn;
}
function planOf(fn) {
  const types = verify(fn), number = new Map(), buffers = [], steps = [], values = fn.values().filter((v) => !v.is('ret'));
  for (const v of [...fn.params, ...values]) {
    if (v.kind === 'reshape' && !fn.params.includes(v)) { const from = number.get(v.arg(0)); number.set(v, buffers.length); buffers.push({ name: v.ref, shape: types.get(v), same: buffers[from].same ?? from }); continue; }
    number.set(v, buffers.length); const data = !fn.params.includes(v) && v.is('weight') ? v.value.data : undefined; buffers.push({ name: v.ref, shape: types.get(v), data }); if (data || fn.params.includes(v)) continue;
    const s = { kernel: v.kind, args: v.args.map((a) => number.get(a)), out: number.get(v) }; if (Object.keys(v.attrs).length) s.attrs = v.attrs; steps.push(s);
  }
  return { input: 0, output: number.get(resultOf(fn)), buffers, steps };
}
// once: the buffers and the kernels; the returned function answers requests. keep: also return the buffers
function prepare(plan, table = kernels, keep = null) {
  const bufs = []; plan.buffers.forEach((b, i) => { bufs[i] = tensor(b.shape, b.same !== undefined ? bufs[b.same].data : b.data ?? new Float32Array(size(b.shape))); }); if (keep) keep.push(...bufs);
  const steps = plan.steps.map((s) => { if (!table[s.kernel]) throw new Error(`no kernel for ${s.kernel}`); return { kernel: table[s.kernel], out: bufs[s.out], args: s.attrs ? [...s.args.map((a) => bufs[a]), s.attrs] : s.args.map((a) => bufs[a]) }; });
  return function run(x) { bufs[plan.input].data.set(x); for (const s of steps) s.kernel(s.out, ...s.args); return bufs[plan.output].data; };
}
const up = (n) => Math.ceil(n / 64) * 64;
function load(file, table = kernels) {
  const text = (a, b) => new TextDecoder().decode(file.subarray(a, b)); if (text(0, 8) !== MAGIC) throw new Error('not an engine file'); const n = new DataView(file.buffer).getUint32(8, true), plan = JSON.parse(text(12, 12 + n)), start = up(12 + n);
  for (const b of plan.buffers) if (b.at !== undefined) b.data = new Float32Array(file.buffer, start + b.at, size(b.shape)); return prepare(plan, table);
}
module.exports = { importGraph, planOf, prepare, load, writeEngine, kernels, IMPORT };
