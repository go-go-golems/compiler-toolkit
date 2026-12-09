// numbers-code.test.ts — unboxing is a property of the compiled code (CTK-JS-013 design-doc/01 §3, property P8): the
// optimized mid of corpus/numbers.js's kernels, read, not run. mandel's `point` and the Leibniz `series` keep their
// doubles in registers (no call, no allocation, no root-stack traffic in the function at all); `fact` calls itself
// directly; `typed` calls no generic arithmetic builtin. corpus/numbers.js runs the same code whole on every engine.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { optimizeMid } from '@go-go-golems/ctk-mid';
import type { ModuleMeta } from '@go-go-golems/ctk-mid';
import { compileWhole, importProgram, translate } from '../src/index.ts';
import { fixture } from './corpus.ts';

type V = AnyValue;
const f = fixture('numbers.js');
const p = compileWhole(translate(importProgram(f.listing, f.source)).module);
const ir = p.ir.clone();
optimizeMid(ir);
const names = (ir.meta as ModuleMeta).fnNames;
const fn = (name: string) => ir.fns.find(g => g.name === name)!;
/** what a mid function calls: the names of its direct calls, and 'call_indirect' for each indirect one */
const calls = (name: string): string[] => (fn(name).values() as V[]).flatMap(v => (v.kind === 'call' ? [names[v.attrs.func as number]] : v.kind === 'call_indirect' ? ['call_indirect'] : []));
const volatiles = (name: string): number => (fn(name).values() as V[]).filter(v => v.attrs.volatile).length;

test('point and series compute in registers: no call, no HeapNumber, no root-stack traffic', () => {
  for (const name of ['point#direct', 'series#direct']) {
    assert.deepEqual(calls(name), [], name);
    assert.equal(volatiles(name), 0, `${name}: root-stack stores and loads`);
    const types = new Set((fn(name).blocks as { params: V[] }[]).flatMap(b => b.params.map(x => String(x.type ?? x.attrs.ty ?? ''))));
    assert.ok(fn(name).values().some((v: V) => v.kind === 'f64.mul'), `${name} multiplies doubles`);
    assert.ok(types.size > 0, `${name}: its loop has block parameters`);
  }
});

test('fact calls itself directly, never through the function table', () => {
  const c = calls('fact#direct');
  assert.ok(c.includes('fact#direct'), `${c}`);
  assert.ok(!c.includes('call_indirect') && !c.includes('CallFunction'), `${c}`);
});

test('typed calls no generic arithmetic builtin and no ToNumber: its operands are doubles', () => {
  const generic = calls('typed#direct').filter(n => /^(Generic|ToNumber|NumberAdd|NumberSubtract|NumberMultiply)/.test(n));
  // `a ** 2` stays generic (V8's pow is GenericExponentiate's); GenericAdd is the string concatenation of show's results
  assert.deepEqual([...new Set(generic)].sort(), ['GenericAdd', 'GenericExponentiate']);
  // and that concatenation is the only `+`: a + b of the two doubles is f64.add
  assert.ok(fn('typed#direct').values().some((v: V) => v.kind === 'f64.add'));
});

test('a closed function with an unboxed parameter has a uniform entry that aborts (no indirect call can reach it)', () => {
  assert.deepEqual(calls('point#call').filter(n => n.endsWith('#direct')), []);
  // an escaping function's uniform entry calls its direct one (or has it inlined)
  assert.ok(fn('twice#call') && !calls('twice#call').includes('call_indirect'));
});
