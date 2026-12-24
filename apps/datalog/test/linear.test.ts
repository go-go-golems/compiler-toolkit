import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compare } from './updates.ts';

test('random batches: the rows and additions of new databases, and the matches of an updated one', () => {
  const { batches, added, restarts } = compare(7, 40);
  assert.ok(batches === 160 && added > 100 && restarts > 20);
});
