// whole-helpers.ts — whole programs (CTK-JS-003 design-doc/01 §5.9, §9): every function of a corpus program, the top
// level included, compiled into one module with the runtime and the image, run as a WASI command with no interpreter in
// the process, on mid's interpreter, WebAssembly and native code; each prints exactly what node printed. Output is
// compared, never code. The other corpus programs are reported with what keeps them from compiling whole.
//
// The tests are in files per engine and share of WHOLE, each a runner process of its own
// (tools/gate/docs/playbook-feature-tests.md §2.5): whole-mid-k.test.ts, whole-wasm-k.test.ts, whole-native-k.test.ts
// each compile a fixed share of the programs and run them on one engine, the shares balanced by a program's cost (a
// constant for the runtime it carries, plus its listing's length); whole-other.test.ts has mid without its optimizer
// and the other corpus programs. Under TK_CHECKS only the Wasm files run programs (the runtime's checks are in the
// program: one engine runs them; mid's and native's files have one skipped test). A program costs about 23 s on three engines in one process (the coordinator's
// measurement: compileWhole 2.8 s, mid 5.3 s, Wasm 6.9 s, native 7.8 s; mid's optimizer alone 17.2 s under TK_CHECKS),
// so each file holds a few: SHARES per engine keeps a file near a minute with checks off and under two with checks on.
// Setup per process is about a second (the runtime's parse and check); a file compiles each of its programs once.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid, verifyMid } from '@go-go-golems/ctk-mid';
import { NO_NATIVE, compileWhole, importProgram, runWhole, translate } from '../src/index.ts';
import type { WholeEngine, WholeProgram } from '../src/index.ts';
import { CORPUS, PROGRAMS, fixture } from './corpus.ts';

/** the done-when's programs (design-doc/01 §9), and the other corpus programs that compile whole */
export const WHOLE = ['sum', 'fib', 'gcd', 'nested', 'overflow', 'bailouts', 'coverage', 'throw', 'counter', 'logic', 'longjumps', 'nullish', 'trycatch', 'numtext', 'strmethods', 'format', 'doubles', 'mixed', 'oddballs', 'coercions',
  // CTK-JS-004's (design-doc/01 §9, §7.3, §7.4, §7.6)
  'closures', 'text', 'bits', 'machine', 'arrays', 'objects', 'shapes', 'forin', 'strict', 'inspect', 'order', 'maps',
  // the integration with CTK-JS-006's engine (design-doc/01 §13.15) and PR #50's review (§13.17, §13.18)
  'regexps', 'indexed',
  // CTK-JS-013's numbers without a profile (design-doc/01 §4)
  'numbers',
  // CTK-JS-014's: what a training run's profile records
  'profiles',
  // CTK-JS-011's library (Symbol, iteration, Map and Set, JSON, the URI functions, the string methods with regular
  // expressions), and the programs that waited for it
  'symbols', 'iterators', 'collections', 'json', 'uri', 'regexpstrings', 'strings', 'exceptions', 'boilerplates', 'literals', 'construct',
  // CTK-JS-016's: Number.prototype.toFixed, which React's server renderer of tools/bench-js's react-ssr calls
  'tofixed',
  // CTK-JS-015's double fields, elements kinds and string fast paths
  'fieldreps', 'elementkinds', 'strfast',
  // CTK-JS-017's calls of several targets and calls inlined in tjs
  'polycalls', 'virtual'];

/** the number of files WHOLE is shared among, per engine (Wasm's files also run under TK_CHECKS, where a program costs
 * the most) */
export const SHARES: Record<WholeEngine, number> = { mid: 6, wasm: 16, native: 7 };

// the programs whole-other.test.ts runs without mid's optimizer
const KEPT = ['counter', 'trycatch', 'strmethods'];
/** a corpus program compiled whole (each test compiles its own: a whole program carries the whole runtime, and a
 * process's programs kept together would outgrow its heap) */
function whole(name: string): WholeProgram {
  const f = fixture(`${name}.js`);
  const { module, skipped } = translate(importProgram(f.listing, f.source));
  assert.deepEqual(skipped.map(s => s.error.message), []);
  return compileWhole(module);
}

// under TK_CHECKS, WebAssembly alone: any engine runs the runtime's checks (they are in the program), and the whole
// programs' three engines are the slow part; checks off, all three
const CHECKS = !!process.env['TK_CHECKS'] && process.env['TK_CHECKS'] !== '0';
// the playbook's tier-0 and tier-1 selectors (tools/gate/docs/playbook-feature-tests.md §4.2): CTK_JS_WHOLE_ENGINES
// (mid,wasm,native) narrows the engines, CTK_JS_WHOLE_PROGRAMS (sum,fib,…) the programs; either set leaves out the
// tests of the other corpus programs and of mid without its optimizer, which are not about the programs named
const ENGINES = process.env['CTK_JS_WHOLE_ENGINES']?.split(',') as WholeEngine[] | undefined;
const SELECTED = process.env['CTK_JS_WHOLE_PROGRAMS']?.split(',');
const NARROWED = !!(ENGINES || SELECTED);
const engines: WholeEngine[] = (CHECKS ? ['wasm'] : ['mid', 'wasm', ...(NO_NATIVE ? [] : ['native'])]).filter(e => !ENGINES || ENGINES.includes(e as WholeEngine)) as WholeEngine[];

/** share k (1 … n) of these corpus programs: by cost, each to the share with the least so far (a program's cost: 1000
 * for the runtime it carries, plus its listing's lines). The stress column's files share WHOLE the same way */
export function balanced(names: readonly string[], k: number, n: number): string[] {
  const cost = (p: string): number => 1000 + readFileSync(join(CORPUS, `${p}.listing`), 'utf8').split('\n').length;
  const loads = Array.from({ length: n }, () => ({ cost: 0, names: [] as string[] }));
  for (const p of [...names].sort((a, b) => cost(b) - cost(a) || (a < b ? -1 : 1))) {
    const least = loads.reduce((m, l) => (l.cost < m.cost ? l : m));
    least.cost += cost(p);
    least.names.push(p);
  }
  return loads[k - 1].names;
}

/** share k (1 … n) of WHOLE (balanced); a program CTK_JS_WHOLE_PROGRAMS names outside WHOLE goes to share 1 */
export function share(k: number, n: number): string[] {
  const mine = balanced(WHOLE, k, n);
  if (!SELECTED) return mine;
  return mine.filter(n => SELECTED.includes(n)).concat(k === 1 ? SELECTED.filter(n => !WHOLE.includes(n)) : []);
}

/** a test per program of share k of the engine's SHARES: compiled whole, run on the engine; none when this mode or
 * CTK_JS_WHOLE_ENGINES leaves the engine out */
export function wholeTests(engine: WholeEngine, k: number): void {
  // a file with no test counts as one passed test in node's summary (and the gate's): say why it has none instead
  if (!engines.includes(engine)) {
    test(`whole programs on ${engine}`, { skip: CHECKS ? 'under TK_CHECKS only Wasm runs the whole programs' : `not among the engines (${engines.join(',') || 'none'})` }, () => {});
    return;
  }
  const names = share(k, SHARES[engine]);
  if (!names.length) test(`whole programs on ${engine}, share ${k}`, { skip: 'no program of this share is selected (CTK_JS_WHOLE_PROGRAMS)' }, () => {});
  for (const name of names)
    test(`${name}.js compiles whole and prints node's output on ${engine}`, () => {
      const p = whole(name);
      assert.deepEqual([...p.rejected], [], 'every function compiles');
      p.ir.apply(tk.std.verifySSA);
      p.ir.apply(verifyMid);
      const r = runWhole(p, engine);
      assert.equal(r.stderr, '', `${engine}: standard error`);
      assert.equal(r.stdout, fixture(`${name}.js`).stdout, `${engine}: standard output`);
      assert.equal(r.code, 0, `${engine}: exit status`);
    });
}

/** mid's interpreter without mid's optimizer, and the corpus programs WHOLE leaves out */
export function otherTests(): void {
  test("whole programs without mid's optimizer print the same (mid's interpreter)", { skip: NARROWED && 'narrowed by CTK_JS_WHOLE_ENGINES or CTK_JS_WHOLE_PROGRAMS' }, () => {
    for (const name of KEPT) {
      const r = runWhole(whole(name), 'mid', { midPlan: mid.baseline });
      assert.equal(r.stdout, fixture(`${name}.js`).stdout, name);
    }
  });

  // the others need what the runtime does not have yet (BigInt): they compile whole and run to an end (an uncaught
  // error printed, not a trap); their output is reported, not gated (design-doc/01 §9)
  test('the other corpus programs compile whole and run to an end', { skip: NARROWED && 'narrowed by CTK_JS_WHOLE_ENGINES or CTK_JS_WHOLE_PROGRAMS' }, () => {
    for (const file of PROGRAMS) {
      const name = file.slice(0, -3);
      if (WHOLE.includes(name)) continue;
      const p = whole(name);
      assert.deepEqual([...p.rejected], [], `${name}: every function compiles`);
      const r = runWhole(p, 'wasm');
      assert.equal(r.code, 0, `${name}: ${r.stderr}`);
    }
  });
}
