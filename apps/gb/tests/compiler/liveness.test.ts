import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveness } from '../../compiler/rv32/liveness.ts';
import type { LiveBlock } from '../../compiler/rv32/liveness.ts';

const sorted = (s: Set<number>) => [...s].sort((a, b) => a - b);

test('liveness through a loop, and in a block no path reaches', () => {
  const blocks: LiveBlock[] = [
    { uses: new Set([1]), defs: new Set([2]), succ: [1] }, //    0: entry
    { uses: new Set([2]), defs: new Set(), succ: [1, 2] }, //    1: loop
    { uses: new Set([3]), defs: new Set(), succ: [] }, //        2: exit
    { uses: new Set([4]), defs: new Set(), succ: [2] }, //       3: unreachable
  ];
  const live = liveness({ blocks });
  assert.deepEqual(live.in.map(sorted), [[1, 3], [2, 3], [3], [3, 4]]);
  assert.deepEqual(live.out.map(sorted), [[2, 3], [2, 3], [], [3]]);
});

test('a block that defines a register kills it', () => {
  const blocks: LiveBlock[] = [
    { uses: new Set(), defs: new Set([5]), succ: [1] },
    { uses: new Set([5, 6]), defs: new Set(), succ: [] },
  ];
  const live = liveness({ blocks });
  assert.deepEqual(live.in.map(sorted), [[6], [5, 6]]);
});
