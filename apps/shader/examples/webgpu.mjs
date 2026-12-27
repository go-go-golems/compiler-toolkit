// This function also runs in a browser with navigator.gpu and the generated WGSL text.
export async function run(gpu, code, input) {
  if (!(input instanceof Uint32Array) || !input.length || input.length % 8 || input.length > 8 * 65535)
    throw Error('expected 1..65535 groups of eight u32 values');
  const adapter = await gpu.requestAdapter();
  if (!adapter) throw Error('no WebGPU adapter');
  const device = await adapter.requestDevice();
  try {
    const shader = device.createShaderModule({ code });
    const pipeline = await device.createComputePipelineAsync({
      layout: 'auto',
      compute: { module: shader, entryPoint: 'main' },
    });
    const size = input.byteLength;
    const src = device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const dst = device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const readback = device.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(src, 0, input);
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [src, dst].map((buffer, binding) => ({ binding, resource: { buffer } })),
    });
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.dispatchWorkgroups(input.length / 8);
    pass.end();
    encoder.copyBufferToBuffer(dst, 0, readback, 0, size);
    device.queue.submit([encoder.finish()]);
    await readback.mapAsync(GPUMapMode.READ);
    const result = new Uint32Array(readback.getMappedRange()).slice();
    readback.unmap();
    return result;
  } finally {
    device.destroy();
  }
}

export async function verify(gpu, code) {
  const xs = Uint32Array.from({ length: 256 }, (_, i) => Math.imul(i + 1, 0x9e3779b9));
  const actual = await run(gpu, code, xs);
  for (let i = 0; i < xs.length; i++) {
    const expected = ((Math.imul(xs[i], 3) + i) ^ 0xa5a5a5a5) >>> 0;
    if (actual[i] !== expected) throw Error('mismatch at ' + i + ' expected ' + expected + ' got ' + actual[i]);
  }
  return actual.length;
}
