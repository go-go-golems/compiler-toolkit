import assert from 'node:assert/strict';
import { test } from 'node:test';
import { instantiate } from '@go-go-golems/ctk-run';
import { lower, midSession, wasmSession } from '../src/mid/index.ts';
import { nativeSession } from '../src/native.ts';
import { decode, encode } from '../src/index.ts';
import { demo, reference } from './samples.ts';

test('Mid accepts direct and mutually recursive tail calls', () => {
  const { program, atoms } = lower(demo);
  const instance = instantiate(program);
  assert.deepEqual(instance.invoke('inc/1', [41 << 2]), [42 << 2]);
  assert.deepEqual(instance.invoke('even/1', [2001 << 2]), [atoms.intern('false')]);
});

for (const [engine, create] of Object.entries({ mid: midSession, wasm: wasmSession, native: nativeSession })) {
  test(engine + ' matches BEAM with collection at every allocation', () => {
    const program = lower(demo, { stress: true });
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
  });
}
