// From the compiler root, run with node --conditions=ctk-source.
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { Tjs } from '../../../../../../apps/js/src/tjs.ts';
import { selectSsrEnumeration } from '../../../../../../apps/js/src/ssr-ir.ts';
const m = Tjs.module();
const f = m.fn('sample', ['receiver'], (b, receiver) => {
  b.loc('sample@17', 'ForInEnumerate');
  const keys = b.runtime_call(receiver, { builtin: 'ForInEnumerate' });
  b.ret(b.runtime_call(keys, { builtin: 'ForInLength' }));
});
f.meta.reps = ['tagged'];
const [site, length] = f.values('runtime_call');
const loc = site.loc;
assert.equal(selectSsrEnumeration(m), 1);
assert.equal(site.attrs.builtin, 'SSREnumerate');
assert.equal(site.loc, loc);
assert.equal(site.arg(0), f.params[0]);
assert.equal(length.arg(0), site);
assert.equal(length.attrs.builtin, 'ForInLength');
assert.equal(selectSsrEnumeration(m), 0);
m.apply(tk.std.verifySSA);
console.log(site.loc.where, String(site), String(length));
