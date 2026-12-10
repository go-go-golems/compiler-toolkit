// interp-helpers.ts — the corpus on the ign interpreter (interp.test.ts's step 2): each program interpreted from its
// imported bytecode prints what node printed, and so it does with its functions compiled (WebAssembly). Four files,
// interp-1.test.ts … interp-4.test.ts, each run every fourth program (tools/gate/docs/playbook-feature-tests.md §2.5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROGRAMS, fixture } from './corpus.ts';
import { interpret } from './interpret.ts';

export const SHARES = 4;

/** the tests of share k (1 … SHARES): every SHARES-th corpus program from the k-th, interpreted, then with its
 * functions compiled */
export function interpTests(k: number): void {
  const mine = PROGRAMS.filter((_, i) => i % SHARES === k - 1);
  for (const program of mine)
    test(`${program}: interpreted from node's bytecode, it prints what node printed`, () => {
      const c = fixture(program);
      assert.equal(interpret(c.listing, false, undefined, { source: c.source }).out, c.stdout);
    });
  for (const program of mine)
    test(`${program}: with its functions compiled (WebAssembly), it still prints what node printed`, () => {
      const c = fixture(program);
      assert.equal(interpret(c.listing, 'wasm', undefined, { source: c.source }).out, c.stdout);
    });
}
