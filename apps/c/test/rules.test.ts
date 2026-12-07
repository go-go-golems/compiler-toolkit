// The rule checker (rulecheck.ts) on a small fixed budget: every rewrite rule of opt.ts and every pass (fold,
// combine-stores, cse, licm, sr, tre, inline) on random trees with effects and on effect-order probes, before and after
// the rewrite, on the checker's interpreter. A difference is a failure unless the case violates a precondition the rule
// or pass is known to assume (rulecheck.ts PRECONDITIONS). Then the checker's own tests: it must find the bugs it was
// built to find, PR #7's if-select rule and tre on the basic-block scheme before CTK-011's fix. Long runs: CTK-011's
// scripts/45-rule-check.ts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { W } from '@go-go-golems/ctk-wasm';
import type { Node } from '@go-go-golems/ctk-wasm';
import { PROBE_PLACES, PRECONDITIONS, checkAll, checkTre, describe, probeRule } from './rulecheck.ts';

const tallies = checkAll({ cases: 20, probeSeeds: 1, seed: 1 });

test('rule checker: no rule or pass changes what a tree does', () => {
  const bad = tallies.filter(t => t.differ > 0);
  assert.equal(bad.length, 0, bad.map(t => describe(t.first!)).join('\n\n'));
});

test('rule checker: every rule and pass fired', () => {
  const idle = tallies.filter(t => t.fired === 0).map(t => t.name);
  assert.deepEqual(idle, []);
});

test('rule checker: differences only where a known precondition is violated', () => {
  for (const t of tallies)
    if (t.firstPre) assert.ok(PRECONDITIONS[t.firstPre.pre!], `${t.name}: precondition ${t.firstPre.pre}`);
  // the offset rules assume that address arithmetic does not wrap, and the checker shows it
  assert.ok(tallies.some(t => /-offset$/.test(t.name) && t.firstPre?.pre === 'addr-wrap'));
});

// PR #7's if-select rule before its fix: it moved the condition after the arms
const cheap = (v: Node, budget = 4): boolean => {
  const ok = /^(local\.get|global\.get|[if](32|64)\.const)$/.test(v.kind) || (v.pure && v.args.length > 0);
  return ok && budget > 0 && v.args.every((a: Node) => cheap(a, budget - 1));
};
const oldIfSelect = tk
  .rules('old', W as any)
  .rule('if-select')
  .match('if(c, seq(a), seq(e))')
  .when(({ a, e }: any, m: Node) => (m.attrs as { type: string }).type !== '' && cheap(a) && cheap(e))
  .to(({ c, a, e }: any, b: any) => b.select(a, e, c));

test("the checker's own test: it finds PR #7's if-select bug", () => {
  const found = [];
  for (const place of PROBE_PLACES)
    for (const rd of ['a', 'e'])
      for (let s = 0; s < 4; s++) {
        const c = probeRule(oldIfSelect, 'if-select', 'c', rd, place, s);
        if (c.verdict === 'differ') found.push(c);
      }
  assert.ok(found.length > 0, 'the probes did not find the old if-select bug');
  assert.match(found[0].detail!, /before/);
});

test("the checker's own test: it finds tre's bug on the basic-block scheme before CTK-011's fix", () => {
  let differ = 0;
  for (let s = 0; s < 20; s++) if (checkTre(s, true).verdict === 'differ') differ++;
  assert.ok(differ > 0);
});
