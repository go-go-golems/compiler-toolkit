// lib/engine3.js: the compiler with an IR in the middle: import, verify, plan. The file and the runtime are Chapter 2's.
const { Net, verify, interpret, resultOf } = require('book:lib/ir');
const { size } = require('book:lib/tensor');
const kernels = require('book:lib/kernels3');
const { topological, writeEngine, load } = require('book:lib/engine2');

//#region importGraph
const OPERATION = {
  MatMul: 'matmul', Add: 'add', Relu: 'relu', Transpose: 'transpose',
};

function importGraph(graph) {
  const names = graph.inputs.map((v) => v.name);
  const fn = Net.module().fn(graph.name, names, (b, ...params) => {
    const value = {};              // ONNX name → value in the IR
    names.forEach((name, i) => { value[name] = params[i]; });
    for (const [name, t] of Object.entries(graph.weights))
      value[name] = b.weight({ value: t }).named(name);
    for (const node of topological(graph.nodes, Object.keys(value))) {
      const operation = OPERATION[node.op];
      if (!operation || node.attributes)
        throw new Error(`unsupported: ${node.op} ${node.name ?? ''}`);
      const args = node.inputs.map((t) => value[t]);
      value[node.outputs[0]] = b[operation](...args);
    }
    b.ret(value[graph.outputs[0].name]);
  });
  fn.meta = { inputs: graph.inputs.map((v) => v.shape),
    output: graph.outputs[0].shape };
  return fn;
}
//#endregion
//#region planOf
function planOf(fn) {
  const types = verify(fn), number = new Map();
  const buffers = [], steps = [];
  const values = fn.values().filter((v) => !v.is('ret'));
  for (const v of [...fn.params, ...values]) {
    number.set(v, buffers.length);
    const data = v.is('weight') ? v.value.data : undefined;
    buffers.push({ name: v.ref, shape: types.get(v), data });
    if (data || fn.params.includes(v)) continue;
    const args = v.args.map((a) => number.get(a));
    steps.push({ kernel: v.kind, args, out: number.get(v) });
  }
  const output = number.get(resultOf(fn));
  return { input: 0, output, buffers, steps };
}
//#endregion
//#region build3
const build = (model) =>
  writeEngine(planOf(importGraph(model.graph)));
//#endregion
// compile one IR function for testing: a function from an input tensor to every buffer of the plan
function compile(fn, { plan = planOf, table = kernels } = {}) {
  const p = plan(fn), bufs = p.buffers.map((b) => ({ type: 'f32', shape: b.shape, data: b.data ? new Float32Array(b.data) : new Float32Array(size(b.shape)) }));
  return (x) => { bufs[p.input].data.set(x.data); for (const s of p.steps) table[s.kernel](bufs[s.out], ...s.args.map((a) => bufs[a])); return { out: bufs[p.output], bufs, plan: p }; };
}
module.exports = { importGraph, planOf, build, compile, load: (file) => load(file, kernels), kernels, OPERATION };
