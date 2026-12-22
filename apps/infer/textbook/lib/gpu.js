// lib/gpu.js: running kernels on a GPU through WebGPU. Everything here is asynchronous: the processor only writes orders.
let device = null, why = null;
// the reader's GPU, or null with the reason in reason()
async function open() {
  if (device) return device; if (typeof navigator === 'undefined' || !navigator.gpu) { why = 'this browser has no WebGPU'; return null; }
  try { const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }); if (!adapter) { why = 'the browser found no usable GPU'; return null; } const f = ['shader-f16', 'subgroups'].filter((x) => adapter.features.has(x)); device = await adapter.requestDevice({ requiredFeatures: f, requiredLimits: { maxStorageBufferBindingSize: Math.min(adapter.limits.maxStorageBufferBindingSize, 2 ** 30), maxBufferSize: Math.min(adapter.limits.maxBufferSize, 2 ** 30) } }); device.lost.then(() => { device = null; }); const i = adapter.info || {}; device.label = [i.vendor, i.architecture, i.description].filter(Boolean).join(' ') || 'a GPU'; device.software = /swiftshader|llvmpipe|basic render/i.test(device.label); return device; } catch (e) { why = e.message; return null; }
}
//#region buffers
const USE = { STORAGE: 0x80, COPY_SRC: 0x4, COPY_DST: 0x8, MAP_READ: 0x1 };
// memory on the GPU, filled with these numbers
function upload(device, data) {
  const buffer = device.createBuffer({ size: data.byteLength,
    usage: USE.STORAGE | USE.COPY_SRC | USE.COPY_DST });
  device.queue.writeBuffer(buffer, 0, data);
  return buffer;
}
//#endregion
//#region compile
// text → a kernel the GPU can run; slow, so once per kernel
async function compile(device, code) {
  const module = device.createShaderModule({ code });
  return device.createComputePipelineAsync({
    layout: 'auto', compute: { module, entryPoint: 'main' } });
}
//#endregion
//#region launch
// write the order "run this kernel on these buffers" into the queue
function launch(device, kernel, buffers, groups, times = 1) {
  const orders = device.createCommandEncoder();
  const pass = orders.beginComputePass();
  pass.setPipeline(kernel);
  pass.setBindGroup(0, device.createBindGroup({
    layout: kernel.getBindGroupLayout(0),
    entries: buffers.map((buffer, binding) =>
      ({ binding, resource: { buffer } })) }));
  for (let i = 0; i < times; i++) pass.dispatchWorkgroups(...groups);
  pass.end();
  device.queue.submit([orders.finish()]);  // returns at once
}
//#endregion
//#region download
// wait for everything in the queue, then copy the numbers back
async function download(device, buffer) {
  const copy = device.createBuffer({ size: buffer.size,
    usage: USE.COPY_DST | USE.MAP_READ });
  const orders = device.createCommandEncoder();
  orders.copyBufferToBuffer(buffer, 0, copy, 0, buffer.size);
  device.queue.submit([orders.finish()]);
  await copy.mapAsync(1);
  const data = new Float32Array(copy.getMappedRange().slice(0));
  copy.destroy();
  return data;
}
//#endregion
// one kernel of lib/wgsl.js on these arrays, start to end
async function run(d, k, arrays) { const p = await compile(d, k.code), bs = [...arrays.map((a) => upload(d, a)), upload(d, new Float32Array(k.out))]; launch(d, p, bs, k.groups); const y = await download(d, bs[bs.length - 1]); bs.forEach((b) => b.destroy()); return y; }
// milliseconds from the first order until the queue is empty; the clock of the page is the only one that every GPU has
async function timed(d, order) { await d.queue.onSubmittedWorkDone(); const t = performance.now(); order(); const sent = performance.now() - t; await d.queue.onSubmittedWorkDone(); return { sent, done: performance.now() - t }; }
//#region profile
// what the machine can do: { launch µs, bandwidth GB/s, peak GFLOP/s }
async function profile(device, progress = () => {}) {
  const W = require('book:lib/wgsl');
  // two sizes of the same work: the difference is free of overhead
  async function slope(kernel, buffers, groups, unit) {
    let n = 1, t = 0;
    while (t < 30 && n < 1e6) {      // long enough for the clock
      n *= 2;
      t = (await timed(device, () =>
        launch(device, kernel, buffers, groups, n))).done;
    }
    const half = (await timed(device, () =>
      launch(device, kernel, buffers, groups, n / 2))).done;
    return (n / 2) * unit / (t - half);         // units per ms
  }
//#endregion
  const empty = await compile(device, '@group(0) @binding(0) var<storage, read_write> y: array<f32>;\n@compute @workgroup_size(1) fn main() { if (y[0] < -1.0) { y[0] = 0.0; } }'), one = upload(device, new Float32Array(4)); progress('launches');
  const launches = await slope(empty, [one], [1], 1); progress('memory');
  const n = Math.min(2 ** 25, device.limits.maxStorageBufferBindingSize / 4), k = W.relu(n), relu = await compile(device, `const SIZE = ${n}u;\n@group(0) @binding(0) var<storage, read> x: array<vec4f>;\n@group(0) @binding(1) var<storage, read_write> y: array<vec4f>;\n@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) id: vec3u) { if (id.x < SIZE / 4) { y[id.x] = max(x[id.x], vec4f(0)); } }`), a = upload(device, new Float32Array(n).fill(1)), b = upload(device, new Float32Array(n)), groups = [Math.min(65535, Math.ceil(n / 4 / 256))];
  const bytes = await slope(relu, [a, b], groups, 8 * Math.min(n, groups[0] * 1024)); progress('arithmetic'); a.destroy(); b.destroy();
  const threads = 256 * 256, rounds = 512, math = await compile(device, `@group(0) @binding(0) var<storage, read_write> y: array<vec4f>;\n@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) id: vec3u) { var p = vec4f(f32(id.x)); var q = p + 1.0; var r = p + 2.0; var s = p + 3.0; for (var i = 0; i < ${rounds}; i++) { p = fma(p, vec4f(0.999), vec4f(0.1)); q = fma(q, vec4f(0.999), vec4f(0.1)); r = fma(r, vec4f(0.999), vec4f(0.1)); s = fma(s, vec4f(0.999), vec4f(0.1)); } y[id.x] = p + q + r + s; }`), c = upload(device, new Float32Array(4 * threads));
  const flop = await slope(math, [c], [threads / 256], threads * rounds * 32); c.destroy(); one.destroy(); progress('done');
  return { launch: 1000 / launches, bandwidth: bytes / 1e6, peak: flop / 1e6 };
}
module.exports = { open, reason: () => why, upload, compile, launch, download, run, timed, profile };
