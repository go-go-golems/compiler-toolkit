import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHECKS } from './conform.ts';
import { compare } from './random.ts';

// A collection at every call in both runs of `npm test`. `npm run fuzz` compares as many as one likes.
for (const [engine, seed, count] of CHECKS ? [['mid', 4, 20]] as const : [['wasm', 1, 10], ['native', 3, 10], ['mid', 2, 60]] as const)
  test(`${count} random programs on ${engine}: all answers in order`, () => {
    const { compared, skipped } = compare(engine, seed, count);
    assert.ok(compared > .9 * count, JSON.stringify({ compared, skipped }));
  });
