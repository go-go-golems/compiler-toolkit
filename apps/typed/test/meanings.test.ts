// What the i32 ops of `typed` mean, in the words of packages/meaning, and what follows: their own `eval`s agree with
// it, and the algebraic rules of the optimizer are right for every value of their variables. The passes' other tests
// run programs on inputs; these are proofs, except for the constants in a rule, which are tried from a list.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkOps, checkPass, checkRules } from '@go-go-golems/ctk-meaning';
import type { Meaning } from '@go-go-golems/ctk-meaning';
import { Typed } from '../src/ir.ts';
import { divToShift, foldRules, simplifyRules } from '../src/passes/basic.ts';
import { identities } from '../src/passes/speed.ts';

const SAME = {
  add: 'add', sub: 'sub', mul: 'mul', div: 'div_s', rem: 'rem_s', divu: 'div_u', remu: 'rem_u',
  and: 'and', or: 'or', xor: 'xor', shl: 'shl', shr: 'shr_s', shru: 'shr_u',
  eq: 'eq', ne: 'ne', lt: 'lt_s', gt: 'gt_s', le: 'le_s', ge: 'ge_s', ltu: 'lt_u', gtu: 'gt_u', leu: 'le_u', geu: 'ge_u',
} as const;
const means = (op: string, f: Meaning) => void (Typed as any).extend(op, { means: f });
for (const [op, name] of Object.entries(SAME)) means(op, ({ i32 }, [x, y]) => i32[name](x, y));
means('eqz', ({ i32 }, [x]) => i32.eqz(x));
means('const', (_, __, { value }) => value);

/** a function of x that returns a tree */
const program = (...trees: ((b: any, x: any, k: (n: number) => any) => any)[]) => {
  const mod = Typed.module() as any;
  trees.forEach((tree, i) => mod.fn(`f${i}`, ['x'], (b: any, x: any) => b.ret(tree(b, x, value => b.const({ value })))));
  return mod;
};

test('the ops do what their meanings say', () => {
  const report = checkOps(Typed as any);
  assert.deepEqual(report.wrong, []);
  // a division can trap; `typed` has no `effect` for that, since its passes ask hasEffect() instead
  assert.deepEqual(report.open.map(r => r.name), ['div', 'rem', 'divu', 'remu']);
});

test('fold and simplify: every rule is right for every input', () => {
  for (const rules of [foldRules, simplifyRules]) {
    const report = checkRules(rules);
    assert.ok(report.ok, String(report));
  }
});

test('identities are right; div-to-shift is wrong, as it is meant to be', () => {
  const mod = program(
    (b, x, k) => b.shl(b.shr(x, k(3)), k(3)),
    (b, x, k) => b.lt(b.and(x, k(15)), k(8)),
    (b, x, k) => b.shl(b.shl(x, k(1)), k(1)),
  );
  assert.notEqual(String(mod.clone().apply(identities)), String(mod));
  const right = checkPass(identities as any, mod), wrong = checkPass(divToShift as any, program((b, x, k) => b.div(x, k(8))));
  assert.ok(right.ok, String(right));
  assert.deepEqual(wrong.results[0].example, { before: 'div(x, 8)', after: 'shr(x, 3)', input: 'x = -1', gives: ['0', '-1'] });
});
