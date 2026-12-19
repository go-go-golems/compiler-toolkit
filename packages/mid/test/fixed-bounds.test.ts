import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { fixedBounds, mid, verifyMid } from '@go-go-golems/ctk-mid';

test('fixed bounds split every original access and leave the resulting SSA valid', () => {
  const m = mid.program({ mems: [{ limits: { min: 1 } }] });
  const f = m.declare('move', ['i32'], ['i32']);
  m.define(f, (b, x) => {
    b['memory.copy'](x, x, x);
    b['memory.fill'](x, x, x);
    b['i32.store'](x, x, { offset: 4, align: 2 });
    b.ret(b['i32.load'](x, { offset: 0, align: 2 }));
  });
  const { ir } = m.finish();
  ir.apply(tk.seq(fixedBounds(65536), tk.std.verifySSA, verifyMid));
  assert.equal(ir.fns[0].values('unreachable').length, 4);
  assert.equal(ir.fns[0].values('i64.gt_u').length, 5);
});
