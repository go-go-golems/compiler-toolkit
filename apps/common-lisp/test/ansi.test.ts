import assert from 'node:assert/strict';
import test from 'node:test';
import { ansiCases, runAnsiCase } from './ansi.ts';

for (const row of ansiCases) {
  test('ANSI control translation ' + row.name, () => {
    assert.deepEqual(runAnsiCase(row), row.expected.map(BigInt));
  });
}
