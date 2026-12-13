import assert from 'node:assert/strict';
import { test } from 'node:test';
import { instantiate } from '@go-go-golems/ctk-run';
import { lower, midSession, wasmSession } from '../src/mid/index.ts';
import { nativeSession } from '../src/native.ts';
import { decode, encode, list } from '../src/index.ts';
import { demo, example, reference } from './samples.ts';

test('Mid accepts direct and mutually recursive tail calls', () => {
  const { program, atoms } = lower(demo);
  const instance = instantiate(program);
  assert.deepEqual(instance.invoke('inc/1', [41 << 2]), [42 << 2]);
  assert.deepEqual(instance.invoke('even/1', [2001 << 2]), [atoms.intern('false')]);
});

for (const [engine, create] of Object.entries({ mid: midSession, wasm: wasmSession, native: nativeSession })) {
  test(engine + ' matches BEAM with collection at every allocation', () => {
    for (const specialize of [false, true]) {
      const program = lower(demo, { stress: true, specialize });
      const instance = create(program);
      try {
        for (const sample of reference.samples) {
          const invoke = () => instance.run(sample.name, ...sample.args.map(decode));
          const label = JSON.stringify(sample);
          if ('error' in sample) assert.throws(invoke, { name: sample.error }, label);
          else assert.deepEqual(encode(invoke()), sample.value, label);
          assert.equal(instance.statistics().sp, 0, label);
        }
        const pair = instance.run('keep_fixture');
        assert.ok(pair && typeof pair === 'object' && 'items' in pair);
        const [saved, cell] = pair.items;
        assert.ok(saved && typeof saved === 'object' && 'items' in saved);
        assert.ok(cell && typeof cell === 'object' && 'head' in cell);
        assert.equal(saved.items[1], cell.tail);
        assert.ok(instance.statistics().moves > 0);
      } finally {
        if ('close' in instance && typeof instance.close === 'function') instance.close();
      }
    }
  });
}

const allocation = JSON.parse(example('allocation.json'));

test('local replacements preserve operand errors and remove three allocations per iteration', () => {
  for (const specialize of [false, true]) {
    const compiled = lower(allocation, { specialize, stress: true, space: 64 });
    const machine = wasmSession(compiled);
    const n = 12;
    assert.equal(machine.run('walk', BigInt(n), 0n), BigInt(n * (n + 1) / 2));
    assert.equal(machine.statistics().allocations, specialize ? 0 : n * 3);
    assert.throws(() => machine.run('first_error', 'bad'), { name: 'ArithmeticError' });
    assert.throws(() => machine.run('wrong'), { name: 'BadArityError' });
    assert.equal(machine.run('guarded', 1n), 'ok');
  }
});

test('space for two cons cells permits churn, but not three retained cells', () => {
  const machine = wasmSession(lower(allocation, { space: 24 }));
  assert.deepEqual(machine.run('churn', 20n, null), list(1n));
  assert.ok(machine.statistics().collections > 0);
  assert.deepEqual(machine.run('retain', 2n, null), list(1n, 2n));
  assert.throws(() => machine.run('retain', 3n, null), { name: 'RuntimeError' });
  assert.throws(() => machine.run('churn', 0n, list(1n, 2n, 3n)), { name: 'RuntimeError' });
});

test('list results can exceed the host recursion limit', () => {
  const n = 1 << 14;
  const machine = wasmSession(lower(allocation, { space: n * 12 }));
  const value = encode(machine.run('retain', BigInt(n), null));
  assert.equal(value[0], 'list');
  assert.equal(value[1].length, n);
  assert.deepEqual(value[1][n - 1], ['integer', String(n)]);
});

test('native mutual tail transfers remain bounded past a million calls', () => {
  const machine = nativeSession(lower(demo));
  try {
    for (const depth of [1n, 1n << 10n, 1n << 20n]) {
      assert.equal(machine.run('even', depth), depth % 2n ? 'false' : 'true');
      assert.equal(machine.statistics().sp, 0);
    }
  } finally {
    machine.close();
  }
});
