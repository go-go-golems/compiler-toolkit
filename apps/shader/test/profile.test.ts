import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compiler, kernel, demo, readSpirv } from '../src/index.ts';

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
