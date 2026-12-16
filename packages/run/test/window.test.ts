import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mid } from '@go-go-golems/ctk-mid';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

const mems = [{ limits: { min: 1, max: 1 } }];
const lane = (word: number) => ({ offset: word * 8, align: 3 });

function kernels() {
  const p = mid.program({ mems, exports: [{ name: 'memory', kind: 'memory', index: 0 }] });
  const next = p.declare('next', [], []), dispatch = p.declare('dispatch', [], []);
  p.exportFunction('dispatch', dispatch);
  p.exportFunction('next', next);
  // Define in reverse order. Invocation and width follow the function index.
  p.define(dispatch, b => {
    const zero = b['i32.const'](0), base = b['i32.const'](8);
    const pc = b['i64.load'](zero, lane(0)), x = b['i64.load'](base, lane(0));
    const valid = b.block('valid'), first = b.block('first'), second = b.block('second'), other = b.block('other');
    b.br(b['i64.ge_u'](pc, b['i64.const'](1n << 32n)), other.to(), valid.to());
    b.at(valid);
    b.switch(b['i32.wrap_i64'](pc), [[0, first.to()], [1, second.to()]], other.to());
    b.at(first);
    b['i64.store'](base, b['i64.mulh_s'](x, x), lane(1));
    b.ret();
    b.at(second);
    b['i64.store'](base, b['i64.mul'](x, x), lane(1));
    b.ret();
    b.at(other);
    b['i64.store'](base, b['i64.const'](-1n), lane(1));
    b.ret();
  });
  p.define(next, b => {
    const zero = b['i32.const'](0);
    b['i64.store'](zero, b['i64.add'](b['i64.load'](zero, lane(0)), b['i64.const'](1n)), lane(0));
    b.ret();
  });
  return p.finish();
}

test('native windows use defined indices, offset views and dense guarded dispatch', () => {
  const unit = kernels(), before = unit.ir.revision;
  const widths = [1, 3], code = nativeWindow(unit, widths);
  widths[1] = 1;
  try {
    assert.ok(code.bytes > 0);
    assert.equal(unit.ir.revision, before);
    const x = -(1n << 62n) + 3n;
    const data = BigInt64Array.of(-2n, 0n, x, 0n, -3n);
    const frame = data.subarray(1, 4);
    for (const [pc, answer] of [[0n, x * x >> 64n], [1n, BigInt.asIntN(64, x * x)], [2n, -1n], [1n << 32n, -1n], [-1n, -1n]]) {
      frame[0] = pc;
      code.invoke(1, frame);
      assert.deepEqual([...data], [-2n, pc, x, answer, -3n]);
      code.invoke(0, frame);
      assert.deepEqual([...data], [-2n, pc + 1n, x, answer, -3n]);
    }
    assert.throws(() => code.invoke(1, data.subarray(1, 3)), /BigInt64Array/);
  } finally { code.close(); }
  code.close();
  assert.throws(() => code.invoke(0, new BigInt64Array(1)), /closed/);
});
