import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '@go-go-golems/ctk-tensor';
import { evaluate } from '@go-go-golems/ctk-tensor/evaluate';
import { tactics } from '../src/tactics.ts';
import { build } from '../src/tune.ts';

const meaning = parse('fn matmul(a: f32[M,K], b: f32[K,N]): f32[M,N] { y[i,j] = sum(k) a[i,k] * b[k,j]; return y; }', 'matmul').fns[0];
const shapes = [[1, 1, 1], [1, 7, 5], [3, 4, 17], [4, 5, 8], [5, 3, 9], [6, 16, 16], [9, 11, 35]];
for (const t of tactics) test(t.name + ' computes the Tix meaning bit for bit', () => {
  let ran = 0;
  for (const [M, K, N] of shapes) if (t.supports({ M, K, N })) {
    const a = Float32Array.from({ length: M * K }, (_, i) => Math.fround(Math.sin(i * 7 + 1) * 10 ** ((i % 9) - 4)));
    const b = Float32Array.from({ length: K * N }, (_, i) => Math.fround(Math.cos(i * 5 + 2) * 10 ** ((i % 7) - 3)));
    const want = evaluate(meaning as any, { a: { shape: [M, K], data: a }, b: { shape: [K, N], data: b } }).data as Float32Array;
    const got = build(t, { M, K, N }).run(a, b);
    assert.deepEqual(new Uint32Array(got.buffer), new Uint32Array(want.buffer), `${M}x${K}x${N}`);
    ran++;
  }
  assert.ok(ran > 0);
});
