import { test } from 'node:test';
import assert from 'node:assert/strict';
import { callCosts } from '../src/native-costs.ts';

test('direct call costs use the caller PC and object, combining only repeated edges', () => {
  const profile = `positions: instr
events: Ir
ob=/work/program.so
0x100 3
cob=/work/lib.so
calls=3 0x200
0x100 81
calls=1 0x200
0x105 22
calls=2 0x200
0x100 55
ob=/work/lib.so
calls=30 0x200
0x100 999
`;
  assert.deepEqual([...callCosts(profile, '/work/program.so')], [
    [0x100, { calls: 5, inclusiveIr: 136 }],
    [0x105, { calls: 1, inclusiveIr: 22 }],
  ]);
  assert.throws(() => callCosts(profile, '/missing.so'), /did not profile/);
});
