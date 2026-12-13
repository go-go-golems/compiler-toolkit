import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMid } from '@go-go-golems/ctk-mid';
import { emitFunction, emitTree, W } from '../src/wasm/index.ts';
import type { Node } from '../src/wasm/index.ts';

test('Wasm instructions retain their direct Mid values only on request', () => {
  const ir = createMid().module();
  let constant!: Node, add!: Node;
  const fn = ir.fn('sum', [], b => {
    const x = b['i32.const'](7);
    const y = b['i32.add'](x, x);
    constant = x;
    add = y;
    b.ret(y);
  });
  fn.meta.results = ['i32'];
  assert.equal(emitFunction(ir.clone().fn('sum')).contributors, undefined);
  const { body, contributors } = emitFunction(fn, { keepOrigins: true });
  assert.ok(contributors);
  assert.equal(contributors.length, body.length);
  const sources = (op: string) => contributors.filter((_, i) => body[i].op === op).flat();
  const copies = sources('i32.const');
  assert.equal(copies.length, 2);
  for (const v of copies) assert.equal(v, constant);
  assert.equal(sources('i32.add')[0], add);
});

test('local.tee combines the two origins and keeps the available location', () => {
  const b = W.builder() as any;
  const value = b['i32.const']({ value: 3 });
  const dst = b['local.get']({ local: 1 });
  b.origin(value);
  const set = b['local.set'](value, { local: 0 });
  b.origin(dst);
  b.loc('example:1');
  const get = b['local.get']({ local: 0 });
  b.origin();
  b.loc(null);
  const { body, contributors, locs } = emitTree('f', b.seq(set, b.drop(get)), { keepOrigins: true });
  assert.deepEqual(body.map(i => i.op), ['i32.const', 'local.tee', 'drop']);
  assert.ok(contributors);
  assert.deepEqual(contributors.map(row => row.length), [0, 2, 0]);
  assert.equal(contributors[1][0], value);
  assert.equal(contributors[1][1], dst);
  assert.equal(locs[1]?.where, 'example:1');
});
