import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid } from '@go-go-golems/ctk-mid';
import { compileWasm } from '../src/compile.ts';
import { I, wasm } from './asm.ts';

test('Wasm validates first, opts into general optimization separately and retains checked preparation', () => {
  const bytes = wasm({ types: [[['i32'], ['i32']]], memory: 1,
    funcs: [{ type: 0, export: 'read', body: [I.get(0), I.load()] }],
  });
  const phases: string[] = [];
  const observe = { after(e: { name: string }) { phases.push(e.name); } };
  tk.instrument(observe, () => compileWasm(bytes, { opt: false, checked: true, verify: true }));
  assert.ok(phases.includes('bounds-checks'));
  assert.ok(!phases.includes('inline'));
  phases.length = 0;
  const plan = mid.standard.derive('read');
  plan.steps().get('function/licm').disable();
  tk.instrument(observe, () => compileWasm(bytes, { opt: false, checked: true, midPlan: plan, verify: true }));
  assert.ok(phases.includes('inline'));
  assert.ok(!phases.includes('licm'));
  assert.ok(phases.indexOf('inline') < phases.indexOf('legalize-mid'));
  assert.ok(phases.indexOf('legalize-mid') < phases.indexOf('bounds-checks'));
  phases.length = 0;
  const invalid = wasm({ types: [[[], ['i32']]], funcs: [{ type: 0, export: 'bad', body: [] }] });
  assert.throws(() => tk.instrument(observe, () => compileWasm(invalid, { midPlan: plan })));
  assert.ok(!phases.includes('inline'));
});
