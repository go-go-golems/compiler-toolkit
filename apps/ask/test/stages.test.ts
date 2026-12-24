// Every stage against the one before it, and the engine as a whole, on random queries, tables and orders of answers
// (check.ts). More of them: npm run fuzz.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, checkRun } from './check.ts';

const SEEDS = Array.from({ length: 160 }, (_, i) => i + 1);

test('random queries give the same rows at every stage, and ask nothing that is not needed', () => {
  let queries = 0, calls = 0, fewer = 0, eager = 0;
  for (const seed of SEEDS) {
    const c = check(seed);
    if (!c) continue;
    queries++;
    calls += c.calls;
    fewer += c.fewer;
    eager += Number(c.eager);
  }
  assert.ok(queries > 140, `${queries} queries`);
  assert.ok(fewer < calls, `${calls} questions before the passes, ${fewer} after`);
  assert.ok(eager < queries / 15, `${eager} queries ask for a whole loop at once`);
});

test('random queries give the same rows with batches, pauses, and a new database now and then', async () => {
  let saves = 0;
  for (const seed of SEEDS) saves += (await checkRun(seed))?.saves ?? 0;
  assert.ok(saves > 100, `${saves} times in another database`);
});
