// guarded.ts — the shared part of the guarded-*.test.ts files (CTK-JS-014; CTK-JS-012 design-doc/01 §5.9): corpus
// programs compiled whole with profiles, right and deliberately wrong, and with guards forced to fail. Every variant
// prints node's output: a guard that fails goes on in its function's generic region. Output is compared, never code.
//
// The files split the variants so that the gate runs them side by side: guarded-right (the program's own training
// run, also under the collector's stress mode), guarded-wrong (profiles of Smis only, of doubles only, a seeded mix),
// guarded-bailouts (every guard failing, about one in three by a seed).
//
// Selectors (tools/gate/docs/playbook-feature-tests.md §4.2): CTK_JS_GUARDED_PROGRAMS (sum,gcd,…) narrows the programs,
// CTK_JS_WHOLE_ENGINES the engines (mid, wasm, native; default native, wasm alone under TK_CHECKS).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { verifyMid } from '@go-go-golems/ctk-mid';
import { NO_NATIVE, compileWhole, importProgram, recordProfile, runWhole, translate } from '../src/index.ts';
import type { Profile, WholeEngine, WholeOptions } from '../src/index.ts';
import { fixture } from './corpus.ts';

const CHECKS = !!process.env['TK_CHECKS'] && process.env['TK_CHECKS'] !== '0';
const ENGINES = process.env['CTK_JS_WHOLE_ENGINES']?.split(',') as WholeEngine[] | undefined;
const engines: WholeEngine[] = ENGINES ?? (CHECKS || NO_NATIVE ? ['wasm'] : ['native']);
/** the corpus programs whose numbers a profile narrows */
export const GUARDED = ['sum', 'fib', 'gcd', 'overflow', 'bailouts', 'doubles', 'mixed', 'numbers', 'profiles', 'closures', 'bits', 'arrays'];
const PROGRAMS = process.env['CTK_JS_GUARDED_PROGRAMS']?.split(',') ?? GUARDED;

export type Variant = [what: string, options: (own: Profile, program: number) => WholeOptions];

/** a test per program: each variant compiled whole and run on the engines, printing node's output */
export function guardedTests(variants: Variant[]): void {
  PROGRAMS.forEach((name, k) =>
    test(`${name}.js, ${variants.map(v => v[0]).join('; ')}: node's output on ${engines.join(', ')}`, () => {
      const f = fixture(`${name}.js`);
      const { module } = translate(importProgram(f.listing, f.source));
      // the training run: the ign interpreter with a recorder (its output is node's: interp.test.ts)
      const own = recordProfile(module, { write: () => {}, label: name });
      for (const [what, options] of variants) {
        const p = compileWhole(module, options(own, k));
        assert.deepEqual([...p.rejected], [], `${what}: every function compiles`);
        if (CHECKS) {
          p.ir.apply(tk.std.verifySSA);
          p.ir.apply(verifyMid);
        }
        for (const e of engines) {
          const r = runWhole(p, e);
          assert.equal(r.stdout, f.stdout, `${what}, ${e}: standard output`);
          assert.equal(r.code, 0, `${what}, ${e}: exit status`);
        }
      }
    }),
  );
}
