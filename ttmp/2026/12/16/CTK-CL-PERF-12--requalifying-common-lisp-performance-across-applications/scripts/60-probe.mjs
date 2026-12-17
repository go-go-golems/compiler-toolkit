// Probe the exact typed back edge, masked i64 load and link pipeline.
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid, MidControl, verifyMid } from '@go-go-golems/ctk-mid';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

const p = mid.program({ mems: [{ limits: { min: 1, max: 1 } }] });
const entry = p.declare('sum', [], []);
p.exportFunction('sum', entry);
p.define(entry, b => {
  const c = new MidControl(b), top = c.label('top', ['i32','i64']), done = c.label('done');
  const index = x => b['i32.const'](x);
  const slot = { align: 3, offset: 0 };
  const end = b['i32.wrap_i64'](b['i64.load'](index(0), slot));
  c.goto(top, index(0), b['i64.const'](0n));
  const [i, total] = c.bind(top);
  c.branchOut(b['i32.ge_u'](i, end), done);
  const address = b['i32.and'](b['i32.shl'](i, index(3)), index(3 * 8));
  const value = b['i64.load'](address, { align: 3, offset: 8 });
  c.goto(top, b['i32.add'](i, index(1)), b['i64.add'](total, value));
  c.bind(done);
  b['i64.store'](index(0), total, slot);
  c.ret();
});
const unit = p.finish();
unit.ir.apply(tk.std.verifySSA).apply(verifyMid);
mid.standard.run(unit.ir);
unit.ir.apply(tk.std.verifySSA).apply(verifyMid);
const frame = BigInt64Array.of(4n, 1n, 2n, 4n, 8n);
const code = nativeWindow(unit, [frame.length]);
try {
  code.invoke(0, frame);
  assert.equal(frame[0], 15n);
  frame[0] = 2n;
  frame[2] = 1n << 35n;
  code.invoke(0, frame);
  assert.equal(frame[0], 1n + (1n << 35n));
  console.log('MASKED', process.arch, process.version, frame[0], code.bytes);
} finally {
  code.close();
}
assert.throws(() => code.invoke(0, frame), /closed/);
