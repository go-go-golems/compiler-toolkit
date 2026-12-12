import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { Tjs } from '../../../../../../apps/js/src/tjs.ts';
import { selectIndexed } from '../../../../../../apps/js/src/ssr-indexed.ts';
const m = Tjs.module();
const f = m.fn('probe', ['obj', 'index', 'keys', 'other'], (b, obj, index, keys, other) => {
  const box = b.runtime_call(obj, { builtin: 'ToObject' });
  const key = b.runtime_call(box, index, keys, { builtin: 'ForInNext' });
  b.runtime_call(other, key, { builtin: 'JSGetKeyed' });
  b.keyed_load(obj, key, { doubles: 1 });
  b.loc('probe@107');
  b.ret(b.runtime_call(obj, key, { builtin: 'JSGetKeyed' }));
});
f.meta.reps = ['tagged', 'tagged', 'tagged', 'tagged'];
const original = f.values('runtime_call')[3];
assert.equal(selectIndexed(m), 2);
assert.equal(selectIndexed(m), 0);
m.apply(tk.std.verifySSA);
const [, key, untouched, first, second] = f.values('runtime_call');
assert.equal(untouched.attrs.builtin, 'JSGetKeyed');
for (const v of [first, second]) {
  assert.equal(v.attrs.builtin, 'SSRGetEnumerated');
  assert.equal(v.arg(0), f.params[0]);
  assert.equal(v.arg(1), key);
  assert.equal(v.arg(2), f.params[1]);
}
assert.equal(second.loc.where, 'probe@107');
assert.ok(second.origin().includes(original));
console.log(String(f));
