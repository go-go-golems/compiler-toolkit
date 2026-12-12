import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMid, Mid, POISON, UBError } from '@go-go-golems/ctk-mid';

test('local operations stay in one Mid definition and inherited operations keep poison checks', () => {
  const local = createMid().op('local.double', { args: 1, type: 'i32', eval: ([x]) => (x * 2) | 0 });
  const other = createMid();
  assert.equal(Mid.ops.has('local.double'), false);
  assert.equal(other.ops.has('local.double'), false);
  assert.notEqual(local.opNamed('ret'), other.opNamed('ret'));
  const mod = local.module();
  mod.fn('f', ['x'], (b, x) => b.ret(b['i32.add'](b['local.double'](b['i32.const'](2)), x)));
  assert.deepEqual(mod.run('f', [3], {}), [7]);
  assert.throws(() => mod.run('f', [POISON], {}), UBError);
});
