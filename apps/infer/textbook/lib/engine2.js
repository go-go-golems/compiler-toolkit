// lib/engine2.js: the smallest complete engine. build(model) → the bytes of an engine file; load(bytes) → a runner.
const { size, tensor } = require('book:lib/tensor');
const { OPS } = require('book:lib/eager');
const kernels = require('book:lib/kernels');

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
//#region makePlan
const KERNEL_OF = { MatMul: 'matmul', Add: 'add', Relu: 'relu' };

function makePlan({ nodes, weights, inputs, outputs }) {
  const buffers = [], number = {};
  const add = (name, shape, data) => {
    number[name] = buffers.length;
    buffers.push({ name, shape, data });
  };
  for (const v of inputs) add(v.name, v.shape);
  for (const [name, t] of Object.entries(weights))
    add(name, t.shape, t.data);

  const steps = [];
  for (const node of topological(nodes, Object.keys(number))) {
    const kernel = KERNEL_OF[node.op];
    if (!kernel) throw new Error(`no kernel for operator ${node.op}`);
    const args = node.inputs.map((t) => number[t]);
    const shapes = args.map((b) => buffers[b].shape);
    add(node.outputs[0], OPS[kernel].shape(...shapes));
    steps.push({ kernel, args, out: number[node.outputs[0]] });
  }
  return { input: number[inputs[0].name],
    output: number[outputs[0].name], buffers, steps };
}
//#endregion
//#region writeEngine
const MAGIC = 'minirt02', ALIGN = 64;
// the next multiple of 64
const up = (n) => Math.ceil(n / ALIGN) * ALIGN;

function writeEngine(plan) {
  // weights go after the header, which holds their positions
  let at = 0;
  const buffers = plan.buffers.map(({ name, shape, data }) => {
    if (!data) return { name, shape };
    const b = { name, shape, at };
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
const build = (model) => writeEngine(makePlan(model.graph));
//#endregion
//#region load
function load(file) {
  const text = (from, to) =>
    new TextDecoder().decode(file.subarray(from, to));
  if (text(0, 8) !== MAGIC) throw new Error('not an engine file');
  const n = new DataView(file.buffer).getUint32(8, true);
  const plan = JSON.parse(text(12, 12 + n)), start = up(12 + n);

  const buffers = plan.buffers.map(({ shape, at }) => {
    if (at === undefined) return tensor(shape);   // to be filled in
    return tensor(shape,                          // a weight, in place
      new Float32Array(file.buffer, start + at, size(shape)));
  });
  const steps = plan.steps.map(({ kernel, out, args }) => ({
    kernel: kernels[kernel],
    out: buffers[out],
    args: args.map((b) => buffers[b]),
  }));

  return function run(x) {
    buffers[plan.input].data.set(x);
    for (const s of steps) s.kernel(s.out, ...s.args);
    return buffers[plan.output].data;
  };
}
//#endregion
module.exports = { topological, makePlan, writeEngine, build, load, KERNEL_OF, MAGIC, ALIGN };
