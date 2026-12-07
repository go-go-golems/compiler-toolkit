// The compiler end to end on a synthetic program (synthetic.mjs), with its machine code pinned. This is what CI can run
// without the games' ROMs; tests/golden/check.mjs covers the games. A change that changes machine code updates these
// rows and the golden tables in the same commit (AGENTS.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syntheticRows } from './synthetic.mjs';

test('the synthetic program compiles to the pinned machine code', () => {
  const { regions, rows } = syntheticRows();
  assert.equal(regions.length, 2);
  assert.deepEqual(regions[0].slice(-5), [[0, 0x100, 2], [0, 0x150, 2], [0, 0x153, 2], [0, 0x156, 2], [0, 0x160, 5]]);
  assert.deepEqual(rows, [
    [21, 269, 3880, '13ca4e8b', 3136, '1b4acdfa'],
    [1, 1, 60, '30069845', 52, '91f30873'],
  ]);
});
