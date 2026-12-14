import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mid } from '@go-go-golems/ctk-mid';
import type { ModuleMeta } from '@go-go-golems/ctk-mid';
import { NativeEntries } from '../src/common/entries.ts';
import * as x64 from '../src/x64/ir.ts';
import * as a64 from '../src/a64/abi.ts';

for (const abi of [x64, a64]) test('tail area proof with ' + abi.INT_ARGS.length + ' argument registers', () => {
  const m = mid.program();
  const types = Array<'i32'>(abi.INT_ARGS.length + 1).fill('i32');
  const wide = m.declare('wide', types, ['i32']);
  const thin = m.declare('thin', ['i32'], ['i32']);
  const root = m.declare('root', ['i32'], ['i32']);
  m.define(wide, (b, ...args) => b.ret(args[args.length - 1]));
  m.define(thin, (b, index) => {
    b['tail.call_indirect'](...types.map(() => index), index, { table: 0, sig: m.typeIndex(types, ['i32']) });
    b.ret(b['i32.const'](0));
  });
  m.define(root, (b, index) => b.ret(b.call(index, { func: thin, ty: 'i32' })));
  m.exportFunction('root', root);
  m.tableIndex('wide');
  m.tableIndex('thin');
  const { module, ir } = m.finish();
  function plan() {
    const entries = new NativeEntries(ir.meta as ModuleMeta);
    entries.planJumps(module, ir, abi.INT_ARGS.length, abi.FLOAT_ARGS.length);
    return entries;
  }
  const privatePlan = plan();
  assert.ok(privatePlan.jumps);
  assert.equal(privatePlan.outgoing.get(root), 8);
  module.exports.push({ kind: 'table', index: 0, name: 'shared' });
  assert.equal(plan().jumps, false);
  module.exports.pop();
  module.exports.push({ kind: 'func', index: thin, name: 'external' });
  assert.equal(plan().jumps, false);
});
