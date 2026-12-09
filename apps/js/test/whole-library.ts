// whole-library.ts — CTK-JS-011's whole programs (design-doc/01 §5): the corpus programs of the library (Symbol and
// the well-known symbols, iteration, Map and Set, JSON, the URI functions, the string methods with regular
// expressions) and those that needed it, compiled whole with the runtime and the image and run on mid's interpreter,
// Wasm and native code, each printing exactly what node printed. Two test files run them (whole-library-new.test.ts:
// the six programs of the library; whole-library-old.test.ts: the five that waited for it), beside whole.test.ts, so
// that no file is a long pole (tools/gate/docs/playbook-feature-tests.md §2.5); the collector's stress column runs them
// too (test/stress/gc-programs.test.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { verifyMid } from '@go-go-golems/ctk-mid';
import { NO_NATIVE, compileWhole, importProgram, runWhole, translate } from '../src/index.ts';
import type { WholeEngine } from '../src/index.ts';
import { fixture } from './corpus.ts';

// under TK_CHECKS, WebAssembly alone (the runtime's checks are in the program, and any engine runs them); checks off,
// all three. CTK_JS_ENGINES narrows them (tier 0 and 1 of the playbook)
const CHECKS = !!process.env['TK_CHECKS'] && process.env['TK_CHECKS'] !== '0';
const ALL: WholeEngine[] = CHECKS ? ['wasm'] : ['mid', 'wasm', ...(NO_NATIVE ? [] : ['native' as const])];
const engines = process.env['CTK_JS_ENGINES'] ? ALL.filter(e => process.env['CTK_JS_ENGINES']!.split(',').includes(e)) : ALL;

/** a test per program: compiled whole once, run on each engine */
export function wholeLibraryTests(names: readonly string[]): void {
  for (const name of names)
    test(`${name}.js compiles whole and prints node's output on ${engines.join(', ')}`, () => {
      const f = fixture(`${name}.js`);
      const { module, skipped } = translate(importProgram(f.listing, f.source));
      assert.deepEqual(skipped.map(s => s.error.message), []);
      const p = compileWhole(module);
      assert.deepEqual([...p.rejected], [], 'every function compiles');
      p.ir.apply(tk.std.verifySSA);
      p.ir.apply(verifyMid);
      for (const e of engines) {
        const r = runWhole(p, e);
        assert.equal(r.stderr, '', `${e}: standard error`);
        assert.equal(r.stdout, f.stdout, `${e}: standard output`);
        assert.equal(r.code, 0, `${e}: exit status`);
      }
    });
}
