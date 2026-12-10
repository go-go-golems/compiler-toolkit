// ics.test.ts — inline caches are a property of the compiled code (CTK-JS-007 design-doc/01 §5): the optimized mid of
// corpus/shapes.js's functions, read, not run. With them, a named load or store calls its miss handler (on a cold path,
// never inlined) and never the generic builtin directly; `{}` allocates inline. Without them (`ics: false`) the generic
// builtins are back. The whole-program tests run shapes.js, which runs the caches' invalidation, on every engine.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { optimizeMid } from '@go-go-golems/ctk-mid';
import type { ModuleMeta } from '@go-go-golems/ctk-mid';
import { compileWhole, importProgram, translate } from '../src/index.ts';
import type { WholeProgram } from '../src/index.ts';
import { fixture } from './corpus.ts';

type V = AnyValue;
const f = fixture('shapes.js');
const module = () => translate(importProgram(f.listing, f.source)).module;
const cached = compileWhole(module());
const generic = compileWhole(module(), { ics: false });

/** the optimized mid of a program, once */
const optimized = new Map<WholeProgram, WholeProgram['ir']>();
/** the names a mid function calls directly, after mid's optimizer */
function calls(p: WholeProgram, name: string): Set<string> {
  let ir = optimized.get(p);
  if (!ir) {
    ir = p.ir.clone();
    optimizeMid(ir);
    optimized.set(p, ir);
  }
  const names = (ir.meta as ModuleMeta).fnNames;
  const fn = ir.fns.find(g => g.name === name);
  assert.ok(fn, name);
  return new Set((fn.values() as V[]).flatMap(v => (v.kind === 'call' ? [names[v.attrs.func as number]] : [])));
}

test('stores through a cache: xy and Vec call StoreICMiss, never SetProperty; `{}` allocates inline', () => {
  for (const name of ['xy#direct', 'Vec#direct']) {
    const c = calls(cached, name);
    assert.ok(c.has('StoreICMiss') && !c.has('SetProperty'), `${name}: ${[...c]}`);
    assert.ok(calls(generic, name).has('SetProperty'), name);
  }
  assert.ok(!calls(cached, 'xy#direct').has('AllocateJSObjectFromMap'));
  assert.ok(calls(generic, 'xy#direct').has('AllocateJSObjectFromMap'));
});

test("loads through a cache: sumX's load of .x calls its miss handler, which stays a call (never inlined), and no GetProperty", () => {
  const c = calls(cached, 'sumX#direct');
  assert.ok(c.has('LoadICMiss') && !c.has('UpdateLoadIC') && !c.has('GetProperty'), `${[...c]}`);
  assert.ok(calls(generic, 'sumX#direct').has('GetProperty'));
});
