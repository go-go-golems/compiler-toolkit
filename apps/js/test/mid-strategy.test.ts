import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mid } from '@go-go-golems/ctk-mid';
import { prepareWhole } from '../src/engines.ts';

test('whole program: only standard preparation can share a cached result', () => {
  const m = mid.program();
  const f = m.declare('id', ['i32'], ['i32']);
  m.define(f, (b, x) => b.ret(b['i32.add'](x, b['i32.const'](0))));
  const input = m.finish();
  const standard = prepareWhole(input);
  assert.equal(prepareWhole(input), standard);
  assert.equal(prepareWhole(input, 'baseline'), input);
  assert.equal(prepareWhole(input, mid.baseline), input);
  assert.equal(prepareWhole(input, mid.standard), standard);
  let visits = 0;
  const plan = mid.standard.derive('inspect').observe(e => { if (e.slot === 'function/licm' && e.changed !== undefined) visits++; });
  const first = prepareWhole(input, plan);
  plan.steps().get('function/licm').disable();
  const second = prepareWhole(input, plan);
  assert.equal(visits, 1);
  assert.notEqual(first.ir, second.ir);
  assert.equal(prepareWhole(input), standard);
  assert.equal(input.ir.fn('id').values('i32.add').length, 1);
});
