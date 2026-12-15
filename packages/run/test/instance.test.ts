import assert from 'node:assert/strict';
import { test } from 'node:test';
import { funcTypes, mid } from '@go-go-golems/ctk-mid';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';

test('native scalar packets preserve each declared width and every signed i64 bit', () => {
  const m = mid.program();
  const sig = { params: ['i64', 'i32', 'f64', 'f32'], results: ['i32', 'f64', 'i64', 'f32', 'i64'] } as const;
  const f = m.declare('packet', [...sig.params], [...sig.results]);
  m.define(f, (b, word, count, real, single) => b.ret(count, real, word, single, b['i64.const'](-1n)));
  m.exportFunction('packet', f);
  const program = m.finish();
  const instance = nativeInstance(program);
  try {
    for (const word of [-(1n << 63n), -(1n << 53n) - 1n, 0n, (1n << 53n) + 1n, (1n << 63n) - 1n]) {
      const values: [number, number, bigint, number, bigint] =
        instance.invoke('packet', [word, -2147483648, -0, 1 / 3], sig);
      assert.deepEqual(values, [-2147483648, -0, word, Math.fround(1 / 3), -1n]);
    }
    const dynamic = funcTypes(program.module)[f];
    const values: (number | bigint)[] = instance.invoke('packet', [9n, 2, 3.25, -0], dynamic);
    assert.deepEqual(values, [2, 3.25, 9n, -0, -1n]);
    assert.throws(() => instance.invoke('packet', [0n], dynamic), /argument count/);
    assert.throws(() => instance.invoke('packet', [1n << 63n, 1, 2, 3], sig), /signed i64/);
    // @ts-expect-error A number cannot supply an i64, even when exactly representable.
    assert.throws(() => instance.invoke('packet', [1, 1, 2, 3], sig), /signed i64/);
    // @ts-expect-error The second argument is an i32.
    assert.throws(() => instance.invoke('packet', [1n, 1n, 2, 3], sig), /number for i32/);
    // @ts-expect-error The literal signature requires all four arguments.
    assert.throws(() => instance.invoke('packet', [1n, 1, 2], sig), /argument count/);
  } finally {
    instance.close();
  }
  instance.close();
  assert.throws(() => instance.invoke('packet', [0n, 0, 0, 0], sig), /closed/);
});

test('native calls reject mismatched declarations before changing instance state', () => {
  const m = mid.program({ globals: [{ type: { type: 'i32', mutable: true }, init: [{ op: 'i32.const', value: 0 }] }] });
  const inc = m.declare('increment', ['i32'], ['i32']);
  m.define(inc, (b, n) => {
    const count = b['i32.add'](b['global.get']({ global: 0, ty: 'i32' }), n);
    b['global.set'](count, { global: 0 });
    b.ret(count);
  });
  m.exportFunction('add', inc);
  const clear = m.declare('clear', [], []);
  m.define(clear, b => { b['global.set'](b['i32.const'](0), { global: 0 }); b.ret(); });
  m.exportFunction('clear', clear);
  const instance = nativeInstance(m.finish());
  try {
    const first: number[] = instance.invoke('add', [10], { params: ['i32'], results: ['i32'] });
    assert.deepEqual(first, [10]);
    assert.throws(() => instance.invoke('add', [1], { params: ['i32'], results: [] }), /result count/);
    assert.throws(() => instance.invoke('add', [1], { params: ['i32'], results: ['i64'] }), /signature/);
    assert.throws(() => instance.invoke('add', [1n], { params: ['i64'], results: ['i32'] }), /signature/);
    assert.throws(() => instance.invoke('add', [], { params: [], results: ['i32'] }), /argument count/);
    assert.deepEqual(instance.invoke('add', [1], { params: ['i32'], results: ['i32'] }), [11]);
    const empty: [] = instance.invoke('clear', [], { params: [], results: [] });
    assert.deepEqual(empty, []);
    assert.deepEqual(instance.invoke('add', [1], { params: ['i32'], results: ['i32'] }), [1]);
  } finally {
    instance.close();
  }
});
