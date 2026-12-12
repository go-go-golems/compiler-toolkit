// guarded.ts — the shared part of the guarded-*.test.ts files (CTK-JS-014; CTK-JS-012 design-doc/01 §5.9): corpus
// programs compiled whole with profiles, right and deliberately wrong, and with guards forced to fail. Every variant
// prints node's output: a guard that fails goes on in its function's generic region. Output is compared, never code.
//
// The files split the variants so that the gate runs them side by side: guarded-right (the program's own training
// run, also under the collector's stress mode), guarded-wrong (profiles of Smis only, of doubles only, a seeded mix),
// guarded-bailouts (every guard failing, about one in three by a seed).
//
// Selectors (tools/gate/docs/playbook-feature-tests.md §4.2): CTK_JS_GUARDED_PROGRAMS (sum,gcd,…, or all) the programs,
// CTK_JS_WHOLE_ENGINES the engines (mid, wasm, native; default native, wasm alone under TK_CHECKS).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { verifyMid } from '@go-go-golems/ctk-mid';
import { NO_NATIVE, compileWhole, importProgram, recordProfile, runWhole, translate } from '../src/index.ts';
import type { Profile, WholeEngine, WholeOptions } from '../src/index.ts';
import { PROGRAMS as CORPUS, fixture } from './corpus.ts';

const CHECKS = !!process.env['TK_CHECKS'] && process.env['TK_CHECKS'] !== '0';
const ENGINES = process.env['CTK_JS_WHOLE_ENGINES']?.split(',') as WholeEngine[] | undefined;
const engines: WholeEngine[] = ENGINES ?? (CHECKS || NO_NATIVE ? ['wasm'] : ['native']);
/** the corpus programs whose numbers a profile narrows, and shapes.js, whose property sites a profile shapes (CTK-JS-007) */
export const GUARDED = ['sum', 'fib', 'gcd', 'overflow', 'bailouts', 'doubles', 'mixed', 'numbers', 'profiles', 'closures', 'bits', 'arrays', 'shapes',
  // CTK-JS-017's calls of several targets and calls inlined in tjs
  'polycalls', 'virtual',
  // CTK-JS-018's closure checks inline (R4) and retyping after inlining (R5)
  'closureis', 'retype',
  // CTK-JS-022's OSR versions: a bailout in a long loop goes on in its OSR version (every guard of it forced to fail too)
  'respeculate'];
// `all`: every corpus program; one with a function that does not compile whole is skipped
const selected = process.env['CTK_JS_GUARDED_PROGRAMS'];
const ALL = selected === 'all';
const PROGRAMS = ALL ? CORPUS.map(f => f.slice(0, -3)) : (selected?.split(',') ?? GUARDED);

export type Variant = [what: string, options: (own: Profile, program: number) => WholeOptions];

/** a test per program: each variant compiled whole and run on the engines, printing node's output */
export function guardedTests(variants: Variant[]): void {
  PROGRAMS.forEach((name, k) =>
    test(`${name}.js, ${variants.map(v => v[0]).join('; ')}: node's output on ${engines.join(', ')}`, t => {
      const f = fixture(`${name}.js`);
      const { module, skipped } = translate(importProgram(f.listing, f.source));
      // with `all`, the reference is the program compiled without a profile (some corpus programs need what apps/js does
      // not have yet and print an uncaught error where node does not: whole-helpers.ts); otherwise node's output
      let reference: Map<WholeEngine, { stdout: string; code: number }> | null = null;
      if (ALL) {
        if (skipped.length) return t.skip('a function does not translate');
        const plain = compileWhole(module);
        if (plain.rejected.size) return t.skip('a function does not compile whole');
        reference = new Map(engines.map(e => [e, runWhole(plain, e)]));
      }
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
          assert.equal(r.stdout, reference?.get(e)!.stdout ?? f.stdout, `${what}, ${e}: standard output`);
          assert.equal(r.code, reference?.get(e)!.code ?? 0, `${what}, ${e}: exit status`);
        }
      }
    }),
  );
}
