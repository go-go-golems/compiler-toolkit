// prune.test.ts — the built-in functions a whole program cannot reach, left out (src/prune.ts, CTK-JS-014). Whether the
// programs still print node's output is the whole-program files' (whole-helpers.ts) and the stress suite's (they
// compile with pruning); this file checks the analysis's own properties on the compiled module, without running it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILTIN_OBJECTS, builtinFunctionNames, compileWhole, importProgram, translate } from '../src/index.ts';
import type { WholeProgram } from '../src/index.ts';
import { fixture } from './corpus.ts';

const compile = (name: string, keepBuiltins = false): { p: WholeProgram; keys: Set<string> } => {
  const f = fixture(`${name}.js`);
  const { module } = translate(importProgram(f.listing, f.source));
  const keys = new Set<string>();
  for (const fn of module.fns) for (const v of fn.values() as { kind: string; attrs: { key?: string } }[]) if (v.attrs.key !== undefined) keys.add(v.attrs.key);
  return { p: compileWhole(module, { keepBuiltins }), keys };
};
/** the builtins a property key names (builtins.ts) */
const underKey = (key: string): string[] =>
  BUILTIN_OBJECTS.flatMap(o => o.props.filter(p => p.key === key).flatMap(p => ('fn' in p.value ? [p.value.fn] : 'getter' in p.value ? [p.value.getter] : 'object' in p.value ? BUILTIN_OBJECTS.filter(x => x.name === (p.value as { object: string }).object && x.fn).map(x => x.fn!.builtin) : [])));

test('fib: the built-ins it cannot reach are left out, with what only they call; console.log stays', () => {
  const { p } = compile('fib');
  const { p: all } = compile('fib', true);
  assert.equal(p.pruned.keptAll, null);
  assert.equal(all.pruned.keptAll, 'keepBuiltins');
  assert.equal(all.pruned.kept.length, builtinFunctionNames().length);
  assert.ok(p.pruned.pruned > 100, `${p.pruned.pruned} pruned`);
  assert.equal(p.pruned.kept.length + p.pruned.pruned, builtinFunctionNames().length);
  assert.ok(p.ir.fns.length < all.ir.fns.length * 0.6, `${p.ir.fns.length} functions against ${all.ir.fns.length}`);
  const names = new Set((p.ir.fns as { name: string }[]).map(f => f.name));
  assert.ok(names.has('ConsoleLog') && names.has('PrunedBuiltin'));
  for (const gone of ['MathMax', 'StringPrototypeCharCodeAt', 'ArrayPrototypeMap']) assert.ok(!names.has(gone), gone);
});

test('every built-in under a key the program names stays (programs that prune)', () => {
  for (const name of ['arrays', 'maps', 'regexps', 'order', 'inspect', 'strings']) {
    const { p, keys } = compile(name);
    if (p.pruned.keptAll !== null) continue;
    const kept = new Set(p.pruned.kept);
    for (const k of keys) for (const b of underKey(k)) assert.ok(kept.has(b), `${name}: ${b} (key ${k})`);
  }
});

test('a keyed load whose key may be a string keeps every built-in', () => {
  const { p } = compile('strmethods');
  assert.match(p.pruned.keptAll ?? '', /a keyed load/);
  assert.equal(p.pruned.pruned, 0);
});

test('a well-known symbol reachable code names is a key: the methods under it stay (CTK-JS-011)', () => {
  // regexpstrings.js calls replace, split and match with regular expressions: the String methods reach
  // RegExp.prototype[@@replace] and the others through the symbol, a constant of the runtime's code, not a string
  const { p } = compile('regexpstrings');
  assert.equal(p.pruned.keptAll, null);
  const kept = new Set(p.pruned.kept);
  for (const k of ['@@replace', '@@split', '@@match']) for (const b of underKey(k)) assert.ok(kept.has(b), `${b} (key ${k})`);
});
