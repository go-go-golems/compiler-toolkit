import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Net, plan, quantized, toTix } from '../src/net.ts';
import type { Tensor } from '../src/net.ts';
import { compile } from '@go-go-golems/ctk-tensor';

const T = (r: number, c: number, s: number): Tensor => ({ shape: [r, c], data: Float32Array.from({ length: r * c }, (_, i) => Math.fround(Math.sin(i * s + 1))) });
const vec = (n: number): Tensor => ({ shape: [n], data: Float32Array.from({ length: n }, (_, i) => i / 10) });

test('Q/DQ rules reach an integer kernel and stay within one step of the reference', () => {
  const m = Net.module();
  m.fn('f', ['x'], (b, x) => {
    const xq = b.dq(b.q(b.transpose(b.transpose(b.transpose(x))), { scale: 1 / 127 }), { scale: 1 / 127 });
    const w = b.dq(b.q(b.weight({ value: T(8, 5, 3) }), { scale: 1 / 127 }), { scale: 1 / 127 });
    b.ret(b.transpose(b.dq(b.q(b.matmul(xq, w), { scale: 0.05 }), { scale: 0.05 })));
  });
  const x = T(8, 3, 2), before = m.run('f', [x]) as Tensor;
  const shot = m.snapshot();
  m.apply(quantized);
  console.log(String(m.fn('f'))); console.log(String(m.diff(shot)));
  const after = m.run('f', [x]) as Tensor;
  assert.deepEqual(after.shape, before.shape);
  assert.equal(m.fn('f').values('qmatmul').length, 1);
  assert.equal(m.fn('f').values('matmul').length, 0);
  after.data.forEach((y, i) => assert.ok(Math.abs(y - before.data[i]) <= 0.05 + 1e-6));
});

test('an integer kernel adds whole numbers: a sum above 2^24 is exact', () => {
  const n = 2000, scale = 0.500001 / (n * 127 * 127), ones = (shape: number[]): Tensor => ({ shape, data: new Int8Array(n).fill(127) });
  const m = Net.module();
  m.fn('f', ['a', 'b'], (b, x, y) => { b.ret(b.qmatmul(x, y, { scale })); });
  assert.deepEqual([...(m.run('f', [ones([1, n]), ones([n, 1])]) as Tensor).data], [1]);
});

test('a float graph becomes Tix, then one CUDA unit', () => {
  const m = Net.module();
  m.fn('mlp', ['x'], (b, x) => {
    const h = b.relu(b.add(b.matmul(x, b.weight({ value: T(784, 128, 1) })), b.weight({ value: vec(128) })));
    b.ret(b.add(b.matmul(h, b.weight({ value: T(128, 10, 1) })), b.weight({ value: vec(10) })));
  });
  const source = toTix(m.fn('mlp'), { x: ['B', '784'] });
  console.log(source);
  const g = compile(source);
  const unit = g.get('cuda');
  console.log(unit.kernels.map(k => k.name + ': ' + (k as any).statements).join('\n'), unit.source.split('\n').length, 'lines of CUDA');
  assert.match(unit.source, /__global__/);
});

test('the memory plan never overlaps live tensors', () => {
  const values = [['a', 64, 0, 1], ['b', 32, 1, 2], ['c', 64, 2, 4], ['d', 16, 1, 4], ['e', 48, 4, 5], ['f', 32, 3, 5]].map(([name, bytes, from, to]) => ({ name, bytes, from, to }) as any);
  const p = plan(values);
  console.log(p.naive, p.peak, p.bound);
  for (const x of p.placed) for (const y of p.placed) if (x !== y && x.from <= y.to && y.from <= x.to) assert.ok(x.offset + x.bytes <= y.offset || y.offset + y.bytes <= x.offset);
  assert.ok(p.peak >= p.bound && p.peak <= p.naive);
});
