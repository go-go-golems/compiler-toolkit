// The stress column (CTK-JS-005 design-doc/01 §5.7, §7.4): every corpus program that compiles whole and prints node's
// output, built with a collection at every allocation and the heap verifier around each collection, prints node's
// output again on WebAssembly and natively; CTK-JS-002's ten numbers-only programs do the same run mixed (the
// interpreter calling their generic versions). Not part of `npm test` (minutes, not seconds): `npm run test:gc-stress`,
// and the gate's suite stress/js-gc (.gate.d/37-suites-js-gc.ts) at checkpoint. mid's interpreter is the slow engine:
// it runs the column only when CTK_JS_GC_ENGINES names it (CTK_JS_GC_ENGINES=mid,wasm,native). CTK_JS_GC_PROGRAMS
// names the programs to compile and run (CTK_JS_GC_PROGRAMS=numbers,fib; all of them without it), so that a ticket's
// inner loop stresses its own program without the fixed cost of compiling the whole corpus at load.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Console } from 'node:console';
import { Writable } from 'node:stream';
import { HostRuntime, NO_NATIVE, compileProgram, importProgram, translate } from '../../src/index.ts';
import type { EngineName } from '../../src/index.ts';
import { compileWhole } from '../../src/whole.ts';
import { runWhole } from '../../src/engines.ts';
import type { WholeEngine } from '../../src/engines.ts';
import { PROGRAMS, fixture } from '../corpus.ts';

const STRESS = { interval: 1, verify: true };
const ENGINES = (process.env['CTK_JS_GC_ENGINES'] ?? 'wasm,native').split(',') as WholeEngine[];
const skipOf = (e: WholeEngine): string | false => (e === 'native' ? NO_NATIVE : false);
const ONLY = process.env['CTK_JS_GC_PROGRAMS'] ? new Set(process.env['CTK_JS_GC_PROGRAMS'].split(',')) : null;
const selected = (program: string) => !ONLY || ONLY.has(program.replace(/\.js$/, ''));

for (const program of PROGRAMS.filter(selected)) {
  const c = fixture(program);
  const { module, skipped } = translate(importProgram(c.listing, c.source));
  const plain = skipped.length ? null : compileWhole(module);
  // as whole.test.ts: every function compiles (a closure of a function V8 never compiled, `withoutIR`, is no obstacle:
  // it aborts if called, and then the program does not print node's output)
  const whole = plain && plain.rejected.size === 0;
  // a program prints node's output whole when CTK-JS-003's runtime has everything it needs (Wasm decides)
  const prints = whole ? runWhole(plain!, 'wasm').stdout === c.stdout : false;
  const why = !whole ? 'does not compile whole yet' : !prints ? 'compiles whole, and does not print node’s output yet (CTK-JS-003)' : false;
  for (const engine of ENGINES)
    test(`${program} whole, a collection at every allocation, the heap verified: ${engine}`, { skip: why || skipOf(engine) }, () => {
      const stressed = compileWhole(translate(importProgram(c.listing, c.source)).module, { gc: STRESS });
      const r = runWhole(stressed, engine);
      assert.equal(r.stderr, '');
      assert.equal(r.stdout, c.stdout);
      assert.equal(r.code, 0);
    });
}

/** CTK-JS-002's done-when: the numbers-only programs, run with their functions compiled */
const NUMBERS = ['sum', 'fib', 'gcd', 'nested', 'overflow', 'bailouts', 'coverage', 'doubles', 'mixed', 'oddballs'];
for (const name of NUMBERS.filter(selected))
  for (const engine of ENGINES as EngineName[])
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
