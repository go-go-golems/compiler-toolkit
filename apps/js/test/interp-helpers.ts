// interp-helpers.ts — the corpus on the ign interpreter (interp.test.ts's step 2): each program interpreted from its
// imported bytecode prints what node printed (interp-ign-1.test.ts … interp-ign-4.test.ts), and so it does with its
// functions compiled to WebAssembly (interp-wasm-1.test.ts … interp-wasm-4.test.ts). Each file runs every fourth
// program, a runner process of its own (tools/gate/docs/playbook-feature-tests.md §2.5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ProfileRecorder, readProfile, writeProfile } from '../src/index.ts';
import { PROGRAMS, fixture } from './corpus.ts';
import { interpret } from './interpret.ts';

export const SHARES = 4;

/** the tests of share k (1 … SHARES): every SHARES-th corpus program from the k-th, interpreted (`ign`) or with its
 * functions compiled (`wasm`) */
export function interpTests(engine: 'ign' | 'wasm', k: number): void {
  for (const program of PROGRAMS.filter((_, i) => i % SHARES === k - 1))
    if (engine === 'ign')
      // with a feedback recorder (CTK-JS-014): recording changes nothing a program does, and its profile reads back as
      // written
      test(`${program}: interpreted from node's bytecode (recording a profile), it prints what node printed`, () => {
        const c = fixture(program);
        let rec: ProfileRecorder | null = null;
        assert.equal(interpret(c.listing, false, rt => (rec = ProfileRecorder.on(rt)), { source: c.source }).out, c.stdout);
        const p = rec!.finish();
        assert.deepEqual(readProfile(writeProfile(p)), p);
      });
    else
      test(`${program}: with its functions compiled (WebAssembly), it still prints what node printed`, () => {
        const c = fixture(program);
        assert.equal(interpret(c.listing, 'wasm', undefined, { source: c.source }).out, c.stdout);
      });
}
