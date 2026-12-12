// From the compiler root, node --conditions=ctk-source <this file>
import assert from 'node:assert/strict';
import { Tjs } from '../../../../../../apps/js/src/tjs.ts';
import { selectTjsEnumeration } from '../../../../../../apps/js/src/ssr-tjs.ts';

const m = Tjs.module();
const f = m.fn('props', ['o'], (b, x) => {
  const keys = b.loc('props@4', 'ForInEnumerate').runtime_call(x, { builtin: 'ForInEnumerate' });
  b.ret(b.loc('props@6', 'ForInLength').runtime_call(keys, { builtin: 'ForInLength' }));
});
f.meta.reps = ['tagged'];
const [old, length] = f.values('runtime_call');
assert.equal(selectTjsEnumeration(m), 1);
const [op] = f.values('ssr_enumerate');
assert.equal(op.origin()[0], old);
assert.deepEqual(op.loc, old.loc);
assert.equal(op.spec.effect, 'call');
assert.equal(op.rep, 'tagged');
assert.equal(length.arg(0), op);
assert.equal(selectTjsEnumeration(m), 0);
console.log(String(f));
console.log(op.history(), op.loc);
