// lib/engine2.js: the smallest complete engine. build(model) → the bytes of an engine file; load(bytes) → a runner.
const { size, tensor } = require('book:lib/tensor');
const { OPS } = require('book:lib/eager');
const kernels = require('book:lib/kernels');

//#region makePlan
const KERNEL_OF = { MatMul: 'matmul', Add: 'add', Relu: 'relu' };

function makePlan({ nodes, weights, inputs, outputs }) {
  const buffers = [], number = {};             // tensor name → number
  const addBuffer = (name, shape, data) => {
    number[name] = buffers.length;
    buffers.push({ name, shape, data });
  };
  for (const v of inputs) addBuffer(v.name, v.shape);
  for (const [name, t] of Object.entries(weights))
    addBuffer(name, t.shape, t.data);

  const steps = [];
  for (const node of nodes) {
    const kernel = KERNEL_OF[node.op];
    if (!kernel) throw new Error(`no kernel for operator ${node.op}`);
    const args = node.inputs.map((t) => number[t]);
    // Chapter 1's rule: do the shapes fit, and what comes out?
    const shape = OPS[kernel].shape(...args.map((b) => buffers[b].shape));
    addBuffer(node.outputs[0], shape);
    steps.push({ kernel, args, out: number[node.outputs[0]] });
  }
  return { input: number[inputs[0].name],
    output: number[outputs[0].name], buffers, steps };
}
//#endregion
//#region prepare
function prepare(plan, table = kernels) {
  // once: make every buffer, and look up every kernel
  const buffers = plan.buffers.map((b) => tensor(b.shape, b.data));
  const steps = plan.steps.map(({ kernel, out, args }) => ({
    kernel: table[kernel],
    out: buffers[out],
    args: args.map((b) => buffers[b]),
  }));
  // for every request: fill in the picture, follow the steps
  return function run(x) {
    buffers[plan.input].data.set(x);
    for (const s of steps) s.kernel(s.out, ...s.args);
    return buffers[plan.output].data;
  };
}
//#endregion
//#region topological
// nodes in an order where every input exists before it is used
function topological(nodes, known) {
  const have = new Set(known), waiting = [...nodes], order = [];
  while (waiting.length) {
    const ready = (n) => n.inputs.every((t) => have.has(t));
    const i = waiting.findIndex(ready);
    if (i < 0) {
      const { op, inputs } = waiting[0];
      throw new Error(`no node can run; ${op} still waits for `
        + inputs.filter((t) => !have.has(t)));
    }
    const [node] = waiting.splice(i, 1);
    order.push(node);
    node.outputs.forEach((t) => have.add(t));
  }
  return order;
}
//#endregion
//#region sorted
function sorted(graph) {
  const known = [...graph.inputs.map((v) => v.name),
    ...Object.keys(graph.weights)];
  return { ...graph, nodes: topological(graph.nodes, known) };
}
//#endregion
//#region writeEngine
const MAGIC = 'minirt02', ALIGN = 64;
// the next multiple of 64
const up = (n) => Math.ceil(n / ALIGN) * ALIGN;

function writeEngine(plan) {
  // weights go after the header, which holds their positions
  let at = 0;
  const buffers = plan.buffers.map(({ shape, data }) => {
    if (!data) return { shape };
    const b = { shape, at };
    at = up(at + 4 * data.length);
    return b;
  });
  const header = new TextEncoder().encode(
    JSON.stringify({ ...plan, buffers }));
  const start = up(12 + header.length);     // where weights begin
  const file = new Uint8Array(start + at);
  file.set(new TextEncoder().encode(MAGIC), 0);
  new DataView(file.buffer).setUint32(8, header.length, true);
  file.set(header, 12);
  plan.buffers.forEach(({ data }, i) => {
    if (data) new Float32Array(file.buffer).set(data,
      (start + buffers[i].at) / 4);
  });
  return file;
}
//#endregion
//#region build
const build = (model) => writeEngine(makePlan(sorted(model.graph)));
//#endregion
//#region load
function load(file, table = kernels) {
  const text = (from, to) =>
    new TextDecoder().decode(file.subarray(from, to));
  if (text(0, 8) !== MAGIC) throw new Error('not an engine file');
  const n = new DataView(file.buffer).getUint32(8, true);
  const plan = JSON.parse(text(12, 12 + n)), start = up(12 + n);
  for (const b of plan.buffers)
    if (b.at !== undefined)        // a weight: use it where it lies
      b.data = new Float32Array(
        file.buffer, start + b.at, size(b.shape));
  return prepare(plan, table);
}
//#endregion
module.exports = { topological, sorted, makePlan, prepare, writeEngine, build, load, KERNEL_OF, MAGIC, ALIGN };
