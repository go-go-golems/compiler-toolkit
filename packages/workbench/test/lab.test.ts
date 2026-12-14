import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { FnStep, PassOccurrence } from '@go-go-golems/ctk-workbench';
import { passBoundary } from '../src/page/lab.ts';
import { Workbench } from '@go-go-golems/ctk-workbench/page';

const passes: PassOccurrence[] = [
  { id: 'fold-a', name: 'fold', status: 'reused' },
  { id: 'fold-b', name: 'fold', status: 'disabled' },
  { id: 'dce', name: 'dce', status: 'executed' },
];
const steps: FnStep[] = [
  { seq: 0, stage: 'input', group: 'typed', changed: true, ir: { fn: 'poly', ir: 'typed', blocks: [], lines: [] } },
  { seq: 1, stage: 'fold', group: 'typed', changed: false, occurrence: 'fold-a' },
  { seq: 2, stage: 'dce', group: 'typed', changed: true, occurrence: 'dce', removed: true },
];

test('a disabled repeated pass is an empty boundary, removed functions end the snapshot range', () => {
  assert.deepEqual(passBoundary(steps, passes, passes[0]), { step: 1, before: 0 });
  assert.deepEqual(passBoundary(steps, passes, passes[1]), { step: 1, before: 1 });
  assert.deepEqual(passBoundary(steps, passes, passes[2]), { step: 2, before: 1 });
  const wb = { steps: () => steps } as unknown as Workbench;
  assert.equal(Workbench.prototype.snapshotAt.call(wb, 'poly', 1).snap, steps[0].ir);
  assert.equal(Workbench.prototype.snapshotAt.call(wb, 'poly', 2).snap, null);
});

test('a disabled first occurrence resolves to the next input only if that function is observed', () => {
  const first = { ...passes[0], status: 'disabled' as const };
  const rest = [first, passes[2]];
  assert.deepEqual(passBoundary([steps[0], steps[2]], rest, first), { step: 0, before: 0 });
  assert.equal(passBoundary([], rest, first), null);
  assert.equal(passBoundary([], rest, passes[2]), null);
});
