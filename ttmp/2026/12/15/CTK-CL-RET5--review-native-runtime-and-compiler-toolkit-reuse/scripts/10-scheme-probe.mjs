// Prove the existing profiler and Scheme root layout work together before collecting evidence.
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compiler, decode } from '@go-go-golems/ctk-scheme';
import { keepCollectorsCalled, mid, profileMid, readProfile, verifyMid } from '@go-go-golems/ctk-mid';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { rootStack } from '../../../../../../apps/scheme/src/heap.ts';

const source = `(define (enter) 0)
  (let ((dead (cons #f #f)) (pair (cons 42 #f)))
    (enter)
    (car pair))`;
const g = compiler(source, { file: 'probe.scm', heap: { stress: true, heapBytes: 512, rootBytes: 1024 } });
for (const route of ['direct', 'checked']) {
  const app = g.get(route), { ir, module } = app.program;
  console.log(route, app.core.procedures.map(p => [p.id, p.name, p.at]));
  const globals = module.globals.map(g => g.init[0].value);
  console.log({ rootStack, globals });
  keepCollectorsCalled(ir, ['collect']);
  mid.standard.run(ir);
  const fn = ir.fn('main');
  for (const v of fn.values()) {
    if (v.attrs.volatile || v.kind === 'call' || (v.kind === 'global.set' && v.attrs.global === rootStack.sp))
      console.log(v.block.name, String(v), v.loc?.where, v.origin().map(o => [String(o), o.loc?.where]));
  }
  // The bounded heap including copy space fits beneath the new counter area.
  const limits = module.mems[0].limits;
  limits.min = limits.max;
  const layout = profileMid(ir, module, { mode: 'blocks' });
  ir.apply(tk.std.verifySSA).apply(verifyMid);
  const { exports } = instantiateWeb(app.wasm());
  const value = decode(exports.main()), collections = exports.__collections();
  const data = new Uint8Array(exports.memory.buffer, layout.base, layout.bytes);
  const profile = readProfile(layout, data);
  console.log({ value, collections, blocks: profile.blocks.length, fns:profile.functions });
  assert.equal(value, 42);
  assert.equal(collections, 1);
  assert.equal(profile.functions.find(f => f.name === 'collect').calls, collections);
}
