// A tiny one-call graph to distinguish origin and root preservation.
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { GC_ROOT, Mid, verifyMid } from '@go-go-golems/ctk-mid';
import { createEnumerationModule, selectExtendedEnumeration } from '../../../../../../apps/js/src/ssr-mid.ts';

const local = tk.ir('probe').use(tk.frag.edges).op('a', { args: 1, effect: 'call' }).op('b', { args: 1, effect: 'call' });
const probe = local.module().fn('f', ['x'], (b, x) => b.ret(b.a(x)));
const a = probe.values('a')[0];
GC_ROOT.set(a, true);
const b = a.replaceWith(builder => builder.b(a.arg(0)));
console.log('root follows', GC_ROOT.has(b), 'origin follows', b.origin().includes(a), 'remaining', probe.values('a').length);

const m = createEnumerationModule();
const sig = { params: ['i64'], results: ['i64'] };
Object.assign(m.meta, { fnNames: ['ForInEnumerate', 'SSREnumerate', 'f'], funcTypes: [sig, sig, sig] });
const f = m.fn('f', ['x'], (builder, x) => {
  builder.loc('f@12');
  builder.ret(builder.call(x, { func: 0, ty: 'i64' }));
});
Object.assign(f.meta, sig);
const original = f.values('call')[0];
GC_ROOT.set(original, true);
assert.equal(selectExtendedEnumeration(m, new Set(['f'])), 1);
const call = f.values('call')[0];
const semantic = call.origin()[0];
assert.equal(semantic.kind, 'ssr.enumerate');
assert.equal(semantic.origin()[0], original);
assert.equal(call.loc.where, 'f@12');
assert.ok(GC_ROOT.has(call));
assert.equal(f.values('ssr.enumerate').length, 0);
assert.equal(Mid.ops.has('ssr.enumerate'), false);
f.apply(tk.std.verifySSA);
f.apply(verifyMid);
// This arithmetic distinguishes helper indices. No JavaScript objects are simulated.
const ctx = { call: (i, args) => [BigInt(i) + args[0]] };
assert.equal(semantic.spec.eval([5n], semantic.attrs, ctx), 6n);
assert.deepEqual(m.run('f', [5n], ctx), [6n]);
console.log('origin', semantic.kind, 'site', call.loc.where, 'root', GC_ROOT.has(call), 'target', call.attrs.func);
