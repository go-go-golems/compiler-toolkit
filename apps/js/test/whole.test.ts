// whole.test.ts — whole programs (CTK-JS-003 design-doc/01 §5.9, §9): every function of a corpus program, the top level
// included, compiled into one module with the runtime and the image, run as a WASI command with no interpreter in the
// process, on mid's interpreter, WebAssembly and native code; each prints exactly what node printed. Output is
// compared, never code. The other corpus programs are reported with what keeps them from compiling whole.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { verifyMid } from '@go-go-golems/ctk-mid';
import { NO_NATIVE, compileWhole, importProgram, runWhole, translate } from '../src/index.ts';
import type { WholeEngine, WholeProgram } from '../src/index.ts';
import { PROGRAMS, fixture } from './corpus.ts';

/** the done-when's programs (design-doc/01 §9), and the other corpus programs that compile whole */
export const WHOLE = ['sum', 'fib', 'gcd', 'nested', 'overflow', 'bailouts', 'coverage', 'throw', 'counter', 'logic', 'longjumps', 'nullish', 'trycatch', 'numtext', 'strmethods', 'format', 'doubles', 'mixed', 'oddballs', 'coercions',
  // CTK-JS-004's (design-doc/01 §9, §7.3, §7.4, §7.6)
  'closures', 'text', 'bits', 'machine', 'arrays', 'objects', 'shapes', 'forin', 'strict', 'inspect', 'order', 'maps',
  // the integration with CTK-JS-006's engine (design-doc/01 §13.15) and PR #50's review (§13.17, §13.18)
  'regexps', 'indexed',
  // CTK-JS-013's numbers without a profile (design-doc/01 §4)
  'numbers',
  // CTK-JS-014's: what a training run's profile records
  'profiles'];

// a program compiled once for the tests that use it, and dropped after its last use: a whole program carries the whole
// runtime, and the corpus's programs together outgrow the test process's heap (4 GB)
const compiled = new Map<string, WholeProgram>();
const KEPT = ['counter', 'trycatch', 'strmethods'];
function whole(name: string): WholeProgram {
  let p = compiled.get(name);
  if (!p) {
    const f = fixture(`${name}.js`);
    const { module, skipped } = translate(importProgram(f.listing, f.source));
    assert.deepEqual(skipped.map(s => s.error.message), []);
    compiled.set(name, (p = compileWhole(module)));
  }
  return p;
}

// under TK_CHECKS, WebAssembly alone: any engine runs the runtime's checks (they are in the program), and the whole
// programs' three engines are the file's slow part; checks off, all three
const CHECKS = !!process.env['TK_CHECKS'] && process.env['TK_CHECKS'] !== '0';
// the playbook's tier-0 and tier-1 selectors (tools/gate/docs/playbook-feature-tests.md §4.2): CTK_JS_WHOLE_ENGINES
// (mid,wasm,native) narrows the engines, CTK_JS_WHOLE_PROGRAMS (sum,fib,…) the programs; either set leaves out the
// tests of the other corpus programs and of mid without its optimizer, which are not about the programs named
const ENGINES = process.env['CTK_JS_WHOLE_ENGINES']?.split(',') as WholeEngine[] | undefined;
const SELECTED = process.env['CTK_JS_WHOLE_PROGRAMS']?.split(',');
const NARROWED = !!(ENGINES || SELECTED);
const engines: WholeEngine[] = (CHECKS ? ['wasm'] : ['mid', 'wasm', ...(NO_NATIVE ? [] : ['native'])]).filter(e => !ENGINES || ENGINES.includes(e as WholeEngine)) as WholeEngine[];

for (const name of SELECTED ? WHOLE.filter(n => SELECTED.includes(n)).concat(SELECTED.filter(n => !WHOLE.includes(n))) : WHOLE)
  test(`${name}.js compiles whole and prints node's output on ${engines.join(', ')}`, () => {
    const p = whole(name);
    assert.deepEqual([...p.rejected], [], 'every function compiles');
    p.ir.apply(tk.std.verifySSA);
    p.ir.apply(verifyMid);
    const want = fixture(`${name}.js`).stdout;
    for (const e of engines) {
      const r = runWhole(p, e);
      assert.equal(r.stderr, '', `${e}: standard error`);
      assert.equal(r.stdout, want, `${e}: standard output`);
      assert.equal(r.code, 0, `${e}: exit status`);
    }
    if (!KEPT.includes(name)) compiled.delete(name);
  });

test("whole programs without mid's optimizer print the same (mid's interpreter)", { skip: NARROWED && 'narrowed by CTK_JS_WHOLE_ENGINES or CTK_JS_WHOLE_PROGRAMS' }, () => {
  for (const name of KEPT) {
    const r = runWhole(whole(name), 'mid', { optimize: false });
    assert.equal(r.stdout, fixture(`${name}.js`).stdout, name);
  }
});

// the others need CTK-JS-006's library (JSON, Symbol, regular-expression matching) or Math: they compile whole and run to
// an end (an uncaught error printed, not a trap); their output is reported, not gated (design-doc/01 §9)
test('the other corpus programs compile whole and run to an end', { skip: NARROWED && 'narrowed by CTK_JS_WHOLE_ENGINES or CTK_JS_WHOLE_PROGRAMS' }, () => {
  for (const file of PROGRAMS) {
    const name = file.slice(0, -3);
    if (WHOLE.includes(name)) continue;
    const p = whole(name);
    assert.deepEqual([...p.rejected], [], `${name}: every function compiles`);
    const r = runWhole(p, 'wasm');
    compiled.delete(name);
    assert.equal(r.code, 0, `${name}: ${r.stderr}`);
  }
});
