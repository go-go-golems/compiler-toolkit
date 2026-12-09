// plans.test.ts — the planner against its recorded plans, fixtures/plans.json (test/plans.ts, CTK-JS-010 design §6b):
// every case's plan at every event, and every family's definition. On a mismatch it prints what changed, per case and
// event and per family, and the command that rewrites the file; the rules the plans must keep are plan.test.ts's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentPlans, diffPlans, readPlans, UPDATE } from './plans.ts';

test("the planner's plans are the recorded ones (fixtures/plans.json)", () => {
  const diff = diffPlans(readPlans(), currentPlans());
  if (diff.length)
    assert.fail(
      [`the plans differ from fixtures/plans.json in ${diff.filter(l => !l.startsWith('  ')).length} places:`, ...diff.slice(0, 200), ...(diff.length > 200 ? [`… and ${diff.length - 200} more lines`] : []), `if the change is meant, run \`${UPDATE}\` and commit fixtures/plans.json with it`].join('\n'),
    );
});

test('the differences are readable: a demand added or removed, a family field changed', () => {
  const p = readPlans();
  const q = structuredClone(p);
  const [c] = Object.keys(q.cases);
  const reqs = q.cases[c!]!['test'] as Record<string, string[]>;
  const [r] = Object.keys(reqs);
  const gone = reqs[r!]!.pop()!;
  reqs[r!]!.push('test/new @x64 required cores 2 listed');
  const [f] = Object.keys(q.families);
  q.families[f!]!['timeoutMin'] = 999;
  const d = diffPlans(p, q);
  assert.ok(d.includes(`${c} test:`), d.join('\n'));
  assert.ok(d.includes(`  - ${r} | ${gone}`) && d.includes(`  + ${r} | test/new @x64 required cores 2 listed`), d.join('\n'));
  assert.ok(d.includes(`family ${f} timeoutMin:`) && d.includes('  + 999'), d.join('\n'));
  assert.deepEqual(diffPlans(p, p), []);
});
