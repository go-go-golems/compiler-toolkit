// normal-form.test.ts — join ordering keeps every query's SPJ normal form: the join-order pass rebuilds a block over
// the same leaves with the same conjuncts. The test also shows the normal form tells reorderings apart from changes
// of meaning: dropping a conjunct changes it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindQuery, parseQuery } from '../src/index.ts';
import { normalForm } from '../src/normal-form.ts';
import { joinOrder } from '../src/planner.ts';
import { pruneColumns, rewrites, sequence } from '../src/rules.ts';
import { printPlan } from '../src/print.ts';
import { SCHEMAS, corpus } from './helpers.ts';

test('the join-order pass keeps the normal form of every corpus query, and reorders some', t => {
  let reordered = 0;
  for (const schema of SCHEMAS) {
    const source = corpus(schema);
    const rewritten = bindQuery(parseQuery(source), source).apply(rewrites);
    const ordered = rewritten.clone().apply(joinOrder()).apply(sequence);
    for (const fn of rewritten.fns) {
      const after = ordered.fn(fn.name);
      assert.equal(after.get(normalForm), fn.get(normalForm), `${schema}/${fn.name}`);
      if (printPlan(after) !== printPlan(fn)) reordered++;
    }
  }
  t.diagnostic(`${reordered} of 40 queries reordered`);
  assert.ok(reordered >= 5, `${reordered} queries reordered`);
});

test('pruning keeps the normal form; dropping a conjunct changes it', () => {
  const source = corpus('graph');
  const m = bindQuery(parseQuery(source), source);
  const before = m.fns.map(f => f.get(normalForm));
  const pruned = m.clone().apply(pruneColumns);
  assert.deepEqual(pruned.fns.map(f => f.get(normalForm)), before);
  const broken = m.clone();
  const fn = broken.fn('triangle');
  const join = fn.values('join')[0];
  join.setAttr('cond', { kind: 'lit', value: true });
  assert.notEqual(fn.get(normalForm), before[m.fns.findIndex(f => f.name === 'triangle')]);
});
