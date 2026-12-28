import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compiler, kernel, demo, readSpirv } from '../src/index.ts';
import { littleEndian } from '../src/words.ts';

test('pipeline layout matches renamed entry, remapped storage and vector invocation ID', () => {
  // Equivalent to a direct map but load the whole vec3 and extract X.
  const bytes = compiler(kernel(demo)).get('spirv');
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const words = Array.from({ length: bytes.length / 4 }, (_, i) => data.getUint32(i * 4, true));
  const out = words.slice(0, 5);
  let vector = 0, gid = 0, loaded = 0, component = 0;
  for (let i = 5; i < words.length; i += words[i] >>> 16) {
    const op = words[i] & 65535;
    const a = words.slice(i, i + (words[i] >>> 16));
    if (op === 15) {
      gid = a[a.length - 1];
      // "tint_cs_0", NUL-padded, followed by the interface ID.
      out.push((7 << 16) | 15, a[1], a[2], 0x746e6974, 0x5f73635f, 0x30, gid);
      continue;
    }
    if (op === 71 && a[2] === 34) a[3] = 2;
    if (op === 71 && a[2] === 33) a[3] = a[3] === 0 ? 7 : 4;
    if (op === 23) vector = a[1];
    if (op === 65 && a[3] === gid) {
      loaded = a[2];
      out.push((4 << 16) | 61, vector, loaded, gid);
    } else if (op === 61 && a[3] === loaded) {
      out.push((5 << 16) | 81, a[1], a[2], loaded, 0);
      component = out.length - 1;
    } else out.push(...a);
  }
  const layout = { entryPoint: 'tint_cs_0', input: [2, 7], output: [2, 4] } as const;
  const binary = littleEndian(out);
  assert.equal(readSpirv(binary, layout).run('main', [1, 2]), 0xa5a5a5a2);
  assert.throws(() => readSpirv(binary), /entry/);
  assert.throws(() => readSpirv(binary, { ...layout, entryPoint: 'tint_cs_1' }), /entry/);
  assert.throws(() => readSpirv(binary, { ...layout, input: layout.output }), /overlapping/);
  assert.throws(() => readSpirv(binary, { ...layout, output: [2, 5] }), /bindings/);
  out[component] = 1;
  assert.throws(() => readSpirv(littleEndian(out), layout), /InvocationId.x/);
});

test('map profile rejects malformed framing, vector widths, aliasing and arbitrary indices', () => {
  const bytes = compiler(kernel(demo)).get('spirv');
  assert.throws(() => readSpirv(bytes.slice(0, -1)), /header/);
  const mutate = (op: number, change: (a: Uint32Array) => void, match = (_: Uint32Array) => true) => {
    const copy = bytes.slice(),
      w = new Uint32Array(copy.buffer);
    for (let i = 5; i < w.length; i += w[i] >>> 16) {
      const a = w.subarray(i, i + (w[i] >>> 16));
      if ((w[i] & 65535) === op && match(a)) {
        change(a);
        assert.throws(() => readSpirv(copy), /SPIR-V map profile/);
        return;
      }
    }
    assert.fail('no instruction ' + op);
  };
  mutate(17, (a) => (a[0] = 17));
  mutate(16, (a) => (a[3] = 16));
  mutate(
    71,
    (a) => (a[3] = 0),
    (a) => a[2] === 33 && a[3] === 1,
  );
  mutate(
    65,
    (a) => (a[5] = a[4]),
    (a) => a.length === 6,
  );
  mutate(62, (a) => (a[0] = (a[0] & 0xffff0000) | 224));
});

test('invalid scalar shifts and constants are rejected before optimization', () => {
  assert.throws(() => kernel((b, _, x) => b.shr(x, b.const(32))), /shift/);
  assert.throws(() => kernel((b, i, x) => b.shl(x, i)), /shift/);
  assert.throws(() => kernel((b) => b.const(-1)), /u32/);
});

test('direct source maps reach the same scalar and reject altered indexing', async () => {
  const { readSource } = await import('../src/index.ts');
  const glsl = `#version 450
  layout(local_size_x=8) in;
  layout(set=0,binding=0,std430) readonly buffer Src { uint data[]; } src;
  layout(set=0,binding=1,std430) writeonly buffer Dst { uint data[]; } dst;
  void main(){ uint i=gl_GlobalInvocationID.x; dst.data[i]=(src.data[i]*3u+i)^0xa5a5a5a5u; }`;
  const m = readSource(glsl, 'glsl');
  const text = compiler(m).get('wgsl');
  const round = readSource(text, 'wgsl');
  for (const q of [m, round]) assert.equal(q.run('main', [1, 2]), 0xa5a5a5a2);
  assert.throws(() => readSource(text.replace('src[i]', 'src[i+1u]'), 'wgsl'), /expected/);
  assert.throws(() => readSource(glsl.replace('3u', '3.0'), 'glsl'), /unsigned literal/);
});
