import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compare } from './random.ts';

for (const [engine, seed, count] of [['wasm', 1, 160], ['mid', 2, 60], ['native', 3, 20]] as const)
  test(`${count} random programs on ${engine}: all answers in order`, () => {
    const { compared, skipped } = compare(engine, seed, count);
    assert.ok(compared > .9 * count, JSON.stringify({ compared, skipped }));
  });
