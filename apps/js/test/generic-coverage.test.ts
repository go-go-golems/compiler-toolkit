// generic-coverage.test.ts — the corpus's coverage: functions with an int32 version, with a generic version, refused
// (generic.ts)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COVERAGE, coverage } from './generic.ts';

test('coverage of the corpus: functions with an int32 version, with a generic version, refused', () => {
  const c = coverage();
  if (process.env.CTK_JS_COVERAGE) console.log(c);
  // every function with an int32 version has a generic one; the counts change with the corpus and the policies
  assert.ok(c.int32 <= c.generic);
  assert.deepEqual([c.functions, c.int32, c.generic, c.refused], [c.functions, c.int32, c.generic, c.functions - c.generic]);
  assert.deepEqual([c.functions, c.int32, c.generic], [COVERAGE.functions, COVERAGE.int32, COVERAGE.generic]);
});

