// random.test.ts — a few hundred random circuits, compiled and on
// the reference. fuzz.ts runs as many as you like.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, checkSmall } from './random.ts';

for (const [make, count, least, what] of [
  // the rest have no steady answer to compare with
  ['mixed', 250, 213, 'random circuits'],
  ['stages', 60, 60, 'random stages of transistors, JFETs and tubes'],
] as const)
  test(`${what} do what the reference does`, () => {
    let same = 0;
    for (let seed = 1; seed <= count; seed++) {
      const v = check(seed, make, 1200);
      assert.notEqual(v.what, 'differs', `seed ${seed}: ${v.off}`);
      if (v.what === 'same') same++;
    }
    assert.ok(same >= least, `${same} of ${count} compared`);
  });

for (const [make, count, least, what] of [
  ['mixed', 100, 98, 'random circuits'],
  ['stages', 100, 100, 'random stages'],
] as const)
  test(`${what}, around the point where they rest`, () => {
    let same = 0;
    for (let seed = 1; seed <= count; seed++) {
      const v = checkSmall(seed, make);
      assert.notEqual(v.what, 'differs', `seed ${seed}: ${v.off}`);
      assert.notEqual(v.what, 'refused', `seed ${seed}`);
      if (v.what === 'same') same++;
    }
    assert.ok(same >= least, `${same} of ${count} compared`);
  });

test('triodes whose grid is positive, where the search once went in circles', () => {
  // above the knee the touching plane leads below 0 V, where the
  // tube is closed, and from there back to the supply
  for (const seed of [1330, 1773]) {
    const v = check(seed, 'stages', 1200);
    assert.equal(v.what, 'same', `seed ${seed}: ${v.off}`);
    assert.ok(v.tries < 3, `seed ${seed}: ${v.tries} tries`);
  }
});
