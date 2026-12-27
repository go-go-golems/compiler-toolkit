// A browser queue and callback check. No shader or canvas needed.
export async function probe(gpu, progress = console.log) {
  if (!gpu) throw Error('no WebGPU interface, check the secure context and browser build');
  progress('requestAdapter');
  const adapter = await gpu.requestAdapter();
  if (!adapter) throw Error('no WebGPU adapter, check provider policy and backend diagnostics');
  progress('requestDevice', adapter.limits);
  const device = await adapter.requestDevice();
  try {
    const sent = new Uint32Array([0x12345678, 0x80000000, 0xffffffff, 0x0badf00d]);
    const size = sent.byteLength;
    progress('write and copy');
    const src = device.createBuffer({ size, usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
    const dst = device.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    device.queue.writeBuffer(src, 0, sent);
    const encoder = device.createCommandEncoder();
    encoder.copyBufferToBuffer(src, 0, dst, 0, size);
    device.queue.submit([encoder.finish()]);
    progress('mapAsync');
    await dst.mapAsync(GPUMapMode.READ);
    try {
      const received = new Uint32Array(dst.getMappedRange());
      for (let i = 0; i < sent.length; i++)
        if (received[i] !== sent[i]) throw Error('readback mismatch at word ' + i);
    } finally {
      dst.unmap();
    }
    progress('readback matched');
    return sent.length;
  } finally {
    device.destroy();
  }
}
