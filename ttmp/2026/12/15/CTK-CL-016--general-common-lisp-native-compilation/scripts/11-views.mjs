// CL-016 test preflight. Check the Linux mapping observer and two ways a
// typed array's accessible range can change between calls.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mid } from '@go-go-golems/ctk-mid';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

const p = mid.program({ mems: [{ limits: { min: 1 } }] });
const f = p.declare('set', [], []);
p.define(f, b => {
  b['i64.store'](b['i32.const'](0), b['i64.const'](-1n), { offset: 0, align: 3 });
  b.ret();
});
p.exportFunction('set', f);
function mappings() {
  return readFileSync('/proc/self/maps', 'utf8').split('\n')
    .filter(line => line.includes('/ctk-window-') && line.includes('.so') && line.includes('r-xp')).length;
}
const before = mappings();
const window = nativeWindow(p.finish(), [1]);
try {
  assert.equal(mappings(), before + 1);
  const buf = new ArrayBuffer(16, { maxByteLength: 16 });
  const view = new BigInt64Array(buf, 8, 1);
  window.invoke(f, view);
  assert.equal(view[0], -1n);
  buf.resize(8);
  assert.throws(() => window.invoke(f, view), /BigInt64Array/);
  buf.resize(16);
  window.invoke(f, view);
  assert.equal(view[0], -1n);
  structuredClone(buf, { transfer: [buf] });
  assert.throws(() => window.invoke(f, view), /BigInt64Array/);
} finally { window.close(); }
assert.equal(mappings(), before);
console.log('ELF mapping released, short and detached views rejected');
