import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { MidIR, WasmModule } from '@go-go-golems/ctk-mid';
import { createMid, Mid, POISON, UBError, legalizeMid, readMid, writeMid } from '@go-go-golems/ctk-mid';

test('local operations stay in one Mid definition and inherited operations keep poison checks', () => {
  const local = createMid().op('local.double', { args: 1, type: 'i32', eval: ([x]) => (x * 2) | 0 });
  const other = createMid();
  assert.equal(Mid.ops().has('local.double'), false);
  assert.equal(other.ops().has('local.double'), false);
  assert.notEqual(local.ops().get('ret'), other.ops().get('ret'));
  const mod = local.module();
  mod.fn('f', ['x'], (b, x) => b.ret(b['i32.add'](b['local.double'](b['i32.const'](2)), x)));
  assert.deepEqual(mod.run('f', [3], {}), [7]);
  assert.throws(() => mod.run('f', [POISON], {}), UBError);
});

test('a temporary operation cannot escape through the serializer or target legalization', () => {
  const local = createMid().op('local.twice', { args: 1, type: 'i32', eval: ([x]) => (x * 2) | 0 });
  const ir = local.module();
  const f = ir.fn('answer', [], b => b.ret(b['local.twice'](b['i32.const'](21))));
  const shell: WasmModule = {
    types: [{ params: [], results: ['i32'] }], funcs: [0], names: new Map([[0,'answer']]),
    imports: [], exports: [], tables: [], mems: [], globals: [], tags: [], start: null,
    elems: [], dataCount: null, codes: [], datas: [], customs: [],
  };
  const serialize = () => writeMid(shell, ir as unknown as ModuleOf<MidIR>);
  assert.throws(serialize, /answer: lower private operation local.twice/);
  assert.throws(() => ir.apply(legalizeMid), /answer: lower private operation local.twice/);
  const op = f.values('local.twice')[0];
  op.replaceWith(b => b['i32.add'](op.arg(0), op.arg(0)));
  ir.apply(legalizeMid);
  const back = readMid(serialize());
  assert.equal(back.ir.ir, Mid);
  assert.deepEqual(back.ir.run('answer', [], {}), [42]);
  assert.equal(Mid.ops().has('local.twice'), false);
});
