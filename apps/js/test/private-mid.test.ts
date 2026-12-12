import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tk } from '@go-go-golems/compiler-toolkit';
import { GC_ROOT, Mid } from '@go-go-golems/ctk-mid';
import { TAGGING } from '../src/rtq/heap.ts';
import { createEnumerationModule } from '../src/ssr-mid.ts';

test('enumeration projection is local and keeps the rooted call and its origin', () => {
  const { ir, project } = createEnumerationModule();
  const ty = TAGGING.type;
  const sig = { params: [ty], results: [ty] };
  Object.assign(ir.meta, { fnNames: ['ForInEnumerate', 'SSREnumerate'], funcTypes: [sig, sig] });
  const f = ir.fn('keys', [], b => {
    b.loc('keys@7');
    const receiver = ty === 'i64' ? b['i64.const'](0n) : b['i32.const'](0);
    const value = b.call(receiver, { func: 0, ty });
    GC_ROOT.set(value, true);
    b.ret(value);
  });
  const old = f.values('call')[0];
  assert.equal(project(new Set(['keys'])), 1);
  f.apply(tk.std.verifySSA);
  const [call] = f.values('call');
  assert.equal(call.attrs.func, 1);
  assert.equal(call.loc?.where, 'keys@7');
  assert.equal(call.spec.effect, old.spec.effect);
  assert.equal(call.type, ty);
  assert.ok(GC_ROOT.has(call));
  assert.equal(call.origin()[0].origin()[0], old);
  assert.equal(Mid.ops.has('ssr.enumerate'), false);
});
