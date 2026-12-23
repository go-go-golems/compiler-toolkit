// random.test.ts — a few hundred random circuits, compiled and on
// the reference. fuzz.ts runs as many as you like.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from './random.ts';

test('random circuits do what the reference does', () => {
  const count = 250;
  let same = 0;
  for (let seed = 1; seed <= count; seed++) {
    const v = check(seed, 1200);
    assert.notEqual(v.what, 'differs', `seed ${seed}: ${v.off}`);
    if (v.what === 'same') same++;
  }
  // the rest have no steady answer to compare with
  assert.ok(same > 0.9 * count, `${same} of ${count} compared`);
});
