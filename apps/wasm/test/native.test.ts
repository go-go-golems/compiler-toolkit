// A few spec scripts compiled to x86-64 and run natively (`npm run spec:native` runs the whole suite): integers,
// floats and conversions, calls and call_indirect, memory traps, linking across modules, and the checked build (with
// explicit bounds checks, optimized by opt/checks.ts) on the memory scripts. Every compile runs tk.std.verifySSA on the
// mid after each pass and on the machine IR (compileWasm's `verify`). Needs the system C compiler.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildHost } from '../src/native/build.ts';
import { runScriptNative } from '../src/spec/native.ts';
import { E, wasm, I } from './asm.ts';

const work = join(dirname(fileURLToPath(import.meta.url)), '../out/native');
const host = buildHost(work);

/** refusals whose message differs: the index is not part of a native trap's message */
const KNOWN_MISMATCHES = new Set(['elem:353', 'bulk:221', 'select:324']);

const cases: [suite: 'v1' | 'v2', name: string, checked: boolean][] = [
  ['v1', 'i64', false],
  ['v1', 'conversions', false],
  ['v1', 'f64', false],
  ['v1', 'call_indirect', false],
  ['v1', 'memory_trap', false],
  ['v1', 'memory_trap', true],
  ['v1', 'address', true],
  ['v2', 'memory_copy', true],
  ['v2', 'memory_fill', true],
  ['v1', 'linking', false],
  ['v2', 'bulk', false],
  ['v2', 'table_copy', false],
];
for (const [suite, name, checked] of cases)
  test(`native ${suite} ${name}${checked ? ' (checked)' : ''}`, async () => {
    const r = await runScriptNative(name, { suite, checked, work: join(work, checked ? 'checked' : 'plain'), libDir: work, host, verify: true });
    assert.deepEqual(r.failures, []);
    assert.ok(r.passed > 0);
    const unexplained = r.notes.filter(n => n.includes(': expected') && !KNOWN_MISMATCHES.has(n.split(' ')[0]));
    assert.deepEqual(unexplained, []);
  });

// SIMD (CTK-009 S2): lanes, loads and stores with their traps, in both builds; test/simd-x64.test.ts has the rest
for (const [name, checked] of [
  ['simd_lane', false],
  ['simd_load', true],
  ['simd_store', true],
  ['simd_f32x4_pmin_pmax', false],
] as const)
  test(`native v2 ${name}${checked ? ' (checked)' : ''}: SIMD modules compiled and run, the invalid ones still refused`, async () => {
    const r = await runScriptNative(name, { suite: 'v2', checked, work: join(work, checked ? 'checked' : 'plain'), libDir: work, host, verify: true });
    assert.deepEqual(r.failures, []);
    assert.ok(r.passed > 0 && r.unsupported === 0, `passed ${r.passed}, unsupported ${r.unsupported}`);
  });

test('native: exception handling — a payload, catch_ref, throw_ref, and an uncaught exception', async () => {
  // the same small script on the compiled engine: the tag section, a throw with an i32 payload caught by try_table,
  // a catch_ref whose exnref is dropped, a catch_all_ref whose exnref is thrown again, and an exception nobody catches
  const dir = join(work, '../test-eh-native');
  mkdirSync(dir, { recursive: true });
  const mod = wasm({
    types: [
      [[], []], // 0
      [['i32'], []], // 1: the tag's type
      [[], ['i32']], // 2
      [[], ['i32', 'exnref']], // 3: a catch_ref's label type: the tag's parameters, then the exception
      [[], ['exnref']], // 4: a catch_all_ref's label type
    ],
    tags: [{ type: 1 }],
    funcs: [
      // $throw: (result i32) (throw $e (i32.const 42)) — never returns
      { type: 2, body: [I.i32(42), E.throw(0)] },
      // caught: (result i32) (block (result i32) (try_table (result i32) (catch $e 0) (call $throw)) (return))
      { type: 2, body: [I.block('i32'), E.try_table('i32', [{ kind: 'catch', tag: 0, label: 0 }]), I.call(0), I.end, I.return, I.end], export: 'caught' },
      // uncaught: (call $throw)
      { type: 0, body: [I.call(0), I.drop], export: 'uncaught' },
      // ref: (result i32) the exnref of a catch_ref, dropped
      {
        type: 2,
        body: [I.block(3), E.try_table(null, [{ kind: 'catch_ref', tag: 0, label: 0 }]), I.i32(7), E.throw(0), I.end, I.unreachable, I.end, I.drop],
        export: 'ref',
      },
      // legacy: (result i32) (try (result i32) (call $throw) (catch $e)) — the form clang emits for setjmp/longjmp
      { type: 2, body: [E.try('i32'), I.call(0), E.catch(0), I.end], export: 'legacy' },
      // rethrow: (block (result exnref) (try_table (catch_all_ref 0) (throw $e (i32.const 9)) …)) (throw_ref)
      {
        type: 0,
        body: [I.block(4), E.try_table(null, [{ kind: 'catch_all_ref', label: 0 }]), I.i32(9), E.throw(0), I.end, I.unreachable, I.end, E.throw_ref],
        export: 'rethrow',
      },
    ],
  });
  writeFileSync(join(dir, 'eh.0.wasm'), mod);
  const commands = [
    { type: 'module', line: 1, filename: 'eh.0.wasm' },
    { type: 'assert_return', line: 2, action: { type: 'invoke', field: 'caught', args: [] }, expected: [{ type: 'i32', value: '42' }] },
    { type: 'assert_exception', line: 3, action: { type: 'invoke', field: 'uncaught', args: [] } },
    { type: 'assert_return', line: 4, action: { type: 'invoke', field: 'ref', args: [] }, expected: [{ type: 'i32', value: '7' }] },
    { type: 'assert_return', line: 4.5, action: { type: 'invoke', field: 'legacy', args: [] }, expected: [{ type: 'i32', value: '42' }] },
    { type: 'assert_exception', line: 5, action: { type: 'invoke', field: 'rethrow', args: [] } },
    // a second call after an exception left the module: the state is clean
    { type: 'assert_return', line: 6, action: { type: 'invoke', field: 'caught', args: [] }, expected: [{ type: 'i32', value: '42' }] },
  ];
  writeFileSync(join(dir, 'eh.json'), JSON.stringify({ commands }));
  const r = await runScriptNative('eh', { suite: 'eh', dir, work: join(dir, 'plain'), libDir: work, host, verify: true });
  assert.deepEqual(r.failures, []);
  assert.equal(r.passed, 7);
});

test('an assert_return whose call traps is a failure of that assertion; the script goes on (PR #5 review)', async () => {
  // the host replies `trap 1 unreachable` to f(); decoding that as result words threw and lost the whole script
  const dir = join(work, '../test-native-replies');
  mkdirSync(dir, { recursive: true });
  const mod = wasm({
    types: [[[], ['i32']]],
    funcs: [
      { type: 0, body: [I.unreachable], export: 'f' },
      { type: 0, body: [I.i32(42)], export: 'g' },
    ],
  });
  writeFileSync(join(dir, 'replies.wasm'), mod);
  const ret = (line: number, field: string, value: number) => ({ type: 'assert_return', line, action: { type: 'invoke', field, args: [] }, expected: [{ type: 'i32', value: String(value) }] });
  const commands = [{ type: 'module', line: 1, filename: 'replies.wasm' }, ret(2, 'f', 1), ret(3, 'g', 42), ret(4, 'g', 43), ret(5, 'nope', 0)];
  writeFileSync(join(dir, 'replies.json'), JSON.stringify({ commands }));
  const r = await runScriptNative('replies', { suite: 'v2', dir, work: join(dir, 'plain'), libDir: work, host });
  assert.equal(r.passed, 2); // the module and g() = 42
  assert.deepEqual(r.failures, [
    'replies:2 assert_return: f() = trap 1 unreachable, expected [i32:1]',
    'replies:4 assert_return: g() = [2a], expected [i32:43]',
    'replies:5 assert_return: nope() = error no exported function, expected [i32:0]',
  ]);
});
