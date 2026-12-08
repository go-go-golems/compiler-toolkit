// scenarios.test.ts — every scenario's expectations hold, and a scenario run twice gives the same run.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SCENARIOS } from '../sim/scenarios/index.ts';

for (const s of SCENARIOS)
  test(`scenario ${s.name}: ${s.title}`, () => {
    const r = s.run();
    assert.ok(r.checks.length > 0);
    assert.deepEqual(r.checks.filter(c => !c.ok).map(c => c.text), []);
  });

test('the simulation is deterministic', () => {
  const day = SCENARIOS.find(s => s.name === 'merge-day')!;
  const shape = (): string => {
    const { sim } = day.run();
    return sim.runs.map(r => `${r.family}@${r.host}:${r.start}-${r.end}:${r.how}`).join('|');
  };
  assert.equal(shape(), shape());
});
