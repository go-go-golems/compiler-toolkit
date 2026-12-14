// a64-relax.test.ts — conditional branches out of range in a large AArch64 function become an inverted branch over
// `b` (src/a64/relax.ts, CTK-JS-016); the ones in range, and every branch of a small function, stay as they are.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { relaxBranches } from '../src/a64/relax.ts';

const nops = (n: number) => Array.from({ length: n }, () => '  nop');

test('a b.cond, cbz or tbz farther than its reach is inverted over a b; one in range is kept', () => {
  const lines = ['f:', '  b.eq .Lfar', '  cbnz w3, .Lfar', '  tbz x2, #5, .Lmid', '  b.lt .Lnear', ...nops(10), '.Lnear:', ...nops(20_000), '.Lmid:', ...nops(300_000), '.Lfar:', '  ret'];
  const origins = [undefined, 'compare', 'zero', 'bit', 'near'];
  const out = relaxBranches(lines, 'f', origins);
  assert.deepEqual(origins, [undefined, 'compare', 'compare', undefined, 'zero', 'zero', undefined, 'bit', 'bit', undefined, 'near']);
  assert.deepEqual(out.slice(0, 11), ['f:', '  b.ne .Lf_rlx0', '  b .Lfar', '.Lf_rlx0:', '  cbz w3, .Lf_rlx1', '  b .Lfar', '.Lf_rlx1:', '  tbnz x2, #5, .Lf_rlx2', '  b .Lmid', '.Lf_rlx2:', '  b.lt .Lnear']);
  // a backward branch as well
  const back = relaxBranches(['g:', '.Ltop:', ...nops(300_000), '  cbz x0, .Ltop', '  ret'], 'g');
  assert.deepEqual(back.slice(-4), ['  cbnz x0, .Lg_rlx0', '  b .Ltop', '.Lg_rlx0:', '  ret']);
});

test('a small function is returned as it is', () => {
  const lines = ['h:', '  b.eq .L1', ...nops(100), '.L1:', '  ret'];
  assert.equal(relaxBranches(lines, 'h'), lines);
});
