// generic-int32-off.test.ts — int32 versions off, and a function with no return (generic.ts)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { engineFor, fromBoundary, importProgram, lowerProgram, translate } from '../src/index.ts';
import { capture } from '../src/capture.ts';
import { NO_CAPTURE, fixture } from './corpus.ts';
import { NUMBERS_ONLY } from './generic.ts';
import { interpret } from './interpret.ts';

test('with int32 versions off (whole programs, design-doc/02 §4.9), the generic versions alone run every numbers-only program', () => {
  for (const program of NUMBERS_ONLY) {
    const { out, runtime, tier } = interpret(fixture(program).listing, 'wasm', undefined, { int32: false, source: fixture(program).source });
    assert.equal(out, fixture(program).stdout, program);
    assert.ok([...tier!.program.functions.values()].every(f => f.int32 === null), program);
    assert.ok(!tier!.program.names.some(n => n.endsWith('#int32')), program);
    assert.deepEqual([tier!.stats.int32Calls, runtime.bailouts, [...runtime.calls.keys()]], [0, 0, ['main']], program);
    assert.equal(tier!.stats.genericCalls, runtime.compiledCalls, program);
    tier!.close();
  }
});

test('a function with no return still returns what its policy returns: its entry is well-typed (review of PR #40)', { skip: NO_CAPTURE }, () => {
  // spin never returns, so its tjs has no `ret`; node compiles it only when asked (%PrepareFunctionForOptimization).
  // Its generic version used to be declared as returning i32 (from the empty set of its returns), and spin#entry,
  // which passes the result on as a tagged value, did not validate as Wasm: "i64.and[0] expected type i64, found
  // local.tee of type i32". mid's optimizer hid it by inlining the loop, so the module is built unoptimized here.
  const dir = mkdtempSync(join(tmpdir(), 'ctk-js-spin-'));
  const file = join(dir, 'spin.js');
  writeFileSync(file, 'function spin(x) { for (;;) { x = x + 1; } }\n%PrepareFunctionForOptimization(spin);\nfunction scale(a) { return a * 3; }\nconsole.log(scale(3));\n');
  const { module } = translate(importProgram(capture(file).listing));
  for (const int32 of [true, false]) {
    const program = lowerProgram(module, { int32 });
    assert.ok(program.functions.has('spin'), 'spin is compiled');
    assert.deepEqual(program.runtime.sig('spin').results, [program.runtime.tagged]);
    const engine = engineFor(program, 'wasm');
    const [kind, x] = engine.invoke(program.functions.get('scale')!.entry, [0, 3]);
    assert.equal(fromBoundary(kind, x), 9);
    engine.close();
  }
});
