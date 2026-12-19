import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_NATIVE } from '@go-go-golems/ctk-run/instance';
import { Process, native, planStops, web } from '../src/index.ts';
import { assemble, sum } from '../examples/programs.ts';

const input = await assemble('limit', `(module
  (import "os" "suspend" (func $wait))
  (memory 1)
  (func (export "size") (result i32) memory.size call $wait)
  (func (export "load") (param i32) (result i32)
    call $wait local.get 0 i32.load8_u offset=1)
  (func (export "store") (param i32) call $wait local.get 0 i32.const 0 i32.store)
  (func (export "copy") (param i32 i32 i32) call $wait local.get 0 local.get 1 local.get 2 memory.copy)
  (func (export "fill") (param i32 i32 i32) call $wait local.get 0 local.get 1 local.get 2 memory.fill))`);
const guest = planStops(input).lower();

for (const open of [web, native]) {
  test(`${open.name} enforces the original one-page extent after a move`, { skip: open === native && NO_NATIVE }, () => {
    const run = (name: string, ...args: number[]) => {
      const image = Process.start(guest, web, name, args).freeze();
      const p = Process.thaw(guest, open, image);
      try { return p.reply().results; } finally { p.close(); }
    };
    assert.deepEqual(run('size'), [1]);
    assert.deepEqual(run('load', 65534), [0]);
    assert.deepEqual(run('store', 65532), []);
    assert.deepEqual(run('copy', 65536, 65536, 0), []);
    assert.deepEqual(run('fill', 65535, 42, 1), []);
    for (const x of [65535, -1]) assert.throws(() => run('load', x));
    assert.throws(() => run('store', 65533));
    assert.throws(() => run('copy', 0, 65536, 1));
    assert.throws(() => run('copy', 65536, 0, 1));
    assert.throws(() => run('copy', 65537, 0, 0));
    assert.throws(() => run('fill', 65536, 0, 1));
    assert.throws(() => run('fill', 0, 0, -1));
  });
}

test('stop twice, close the source, finish both variants on a fresh instance', () => {
  for (const late of [false, true]) {
    const guest = planStops(sum({ late })).lower();
    const p = Process.start(guest, web, 'outer', [10]).reply();
    const q = Process.thaw(guest, web, p.freeze());
    assert.equal(q.request?.n, 2);
    assert.deepEqual(q.reply().reply().results, [late ? 505 : 495]);
    q.close();
  }
});
