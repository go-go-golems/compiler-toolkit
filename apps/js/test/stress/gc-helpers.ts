// gc-helpers.ts — the stress column (CTK-JS-005 design-doc/01 §5.7, §7.4): every corpus program that prints node's
// output whole (WHOLE, whole-helpers.ts), built with a collection at every allocation and the heap verifier around each
// collection, prints node's output again on WebAssembly and natively; CTK-JS-002's ten numbers-only programs do the
// same run mixed (the interpreter calling their generic versions). Not part of `npm test` (minutes, not seconds):
// `npm run test:gc-stress`, and the gate's suite stress/js-gc (.gate.d/37-suites-js-gc.ts) at checkpoint, per file
// (tools/gate/node-tests.ts).
//
// The files: gc-wasm-k.test.ts and gc-native-k.test.ts, each a fixed share of WHOLE on one engine (balanced by cost as
// the whole-program files are), and gc-mixed-wasm.test.ts and gc-mixed-native.test.ts. mid's interpreter, the slow
// engine, has no files: by hand, gcTests('mid', k) with CTK_JS_GC_ENGINES=mid. CTK_JS_GC_ENGINES (wasm,native by
// default) leaves an engine's files with one skipped test when it does not name it. CTK_JS_GC_PROGRAMS names the
// programs to compile and run (CTK_JS_GC_PROGRAMS=numbers,fib; all of them without it), so that a ticket's inner loop
// stresses its own program.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Console } from 'node:console';
import { Writable } from 'node:stream';
import { HostRuntime, NO_NATIVE, compileProgram, importProgram, translate } from '../../src/index.ts';
import type { EngineName } from '../../src/index.ts';
import { compileWhole } from '../../src/whole/link.ts';
import { runWhole } from '../../src/engines.ts';
import type { WholeEngine } from '../../src/engines.ts';
import { fixture } from '../corpus.ts';
import { WHOLE, balanced } from '../whole-helpers.ts';

const STRESS = { interval: 1, verify: true };
const ENGINES = (process.env['CTK_JS_GC_ENGINES'] ?? 'wasm,native').split(',') as WholeEngine[];
const skipOf = (e: WholeEngine): string | false => (e === 'native' ? NO_NATIVE : false);
const ONLY = process.env['CTK_JS_GC_PROGRAMS'] ? new Set(process.env['CTK_JS_GC_PROGRAMS'].split(',')) : null;
const selected = (program: string) => !ONLY || ONLY.has(program);
// a file with no test counts as one passed test in node's summary (and the gate's): say why it has none instead
const none = (what: string, names: string[], engine: WholeEngine): boolean => {
  const why = !ENGINES.includes(engine) ? `CTK_JS_GC_ENGINES leaves out ${engine}` : !names.length ? 'CTK_JS_GC_PROGRAMS selects none of them' : '';
  if (why) test(what, { skip: why }, () => {});
  return !!why;
};

/** the number of files per engine: a stressed program costs tens of seconds (a collection at every allocation) */
export const SHARES = 14;

/** share k of WHOLE (of SHARES) stressed on an engine; nothing when CTK_JS_GC_ENGINES leaves the engine out */
export function gcTests(engine: WholeEngine, k: number, n = SHARES): void {
  const names = balanced(WHOLE, k, n).filter(selected);
  if (none(`share ${k} of the whole programs, stressed: ${engine}`, names, engine)) return;
  for (const name of names)
    test(`${name}.js whole, a collection at every allocation, the heap verified: ${engine}`, { skip: skipOf(engine) }, () => {
      const c = fixture(`${name}.js`);
      const stressed = compileWhole(translate(importProgram(c.listing, c.source)).module, { gc: STRESS });
      // a collection at every allocation is slow, and the gate runs many of these files at once: 20 minutes, not
      // runNative's 60 s (numbers.js passed 60 s on a busy uu, r3341, and strfast.js 10 minutes, r4450)
      const r = runWhole(stressed, engine, { timeout: 1_200_000 });
      assert.equal(r.stderr, '');
      assert.equal(r.stdout, c.stdout);
      assert.equal(r.code, 0);
    });
}

/** CTK-JS-002's done-when: the numbers-only programs, run with their functions compiled */
const NUMBERS = ['sum', 'fib', 'gcd', 'nested', 'overflow', 'bailouts', 'coverage', 'doubles', 'mixed', 'oddballs'];
export function mixedTests(engine: EngineName): void {
  const names = NUMBERS.filter(selected);
  if (none(`the numbers-only programs mixed, stressed: ${engine}`, names, engine as WholeEngine)) return;
  for (const name of names)
    test(`${name} mixed, generic versions only, a collection at every allocation, the heap verified: ${engine}`, { skip: skipOf(engine as WholeEngine) }, () => {
      const c = fixture(`${name}.js`);
      const { module } = translate(importProgram(c.listing, c.source));
      let out = '';
      const sink = new Writable({ write: (chunk, _e, done) => ((out += chunk), done()) });
      const runtime = new HostRuntime(module, Object.create(globalThis, { console: { value: new Console(sink) } }));
      // generic versions only, so that every call allocates its HeapNumbers in compiled code
      const tier = compileProgram(module, { engine, int32: false, gc: STRESS });
      runtime.compiled = tier.compiled;
      try {
        runtime.runMain(text => (out += text));
      } finally {
        tier.close();
      }
      assert.equal(out, c.stdout);
      assert.deepEqual([...tier.stats.aborts], [], 'no compiled call aborted');
    });
}
