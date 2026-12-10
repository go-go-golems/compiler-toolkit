// generic-coverage-3.test.ts — the corpus's coverage, share 3 of 3: functions with an int32 version, with a generic
// version, refused (generic.ts)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COVERAGE, COVERAGE_SHARES, coverage } from './generic.ts';

test('coverage of the corpus (programs 3 of 3): functions with an int32 version, with a generic version, refused', () => {
  // the shares add up to the corpus's counts
  const sum = (k: 'functions' | 'int32' | 'generic'): number => COVERAGE_SHARES.reduce((s, c) => s + c[k], 0);
  assert.deepEqual([sum('functions'), sum('int32'), sum('generic')], [COVERAGE.functions, COVERAGE.int32, COVERAGE.generic]);
  const c = coverage(3, 3);
  if (process.env.CTK_JS_COVERAGE) console.log(c);
  // every function with an int32 version has a generic one; the counts change with the corpus and the policies
  assert.ok(c.int32 <= c.generic);
  assert.deepEqual([c.functions, c.int32, c.generic, c.refused], [c.functions, c.int32, c.generic, c.functions - c.generic]);
  const want = COVERAGE_SHARES[2];
  assert.deepEqual([c.functions, c.int32, c.generic], [want.functions, want.int32, want.generic]);
});
