// A few spec scripts compiled to x86-64 and run natively (`npm run spec:native` runs the whole suite): integers,
// floats and conversions, calls and call_indirect, memory traps, linking across modules, and the checked build (with
// explicit bounds checks, optimized by opt/checks.ts) on the memory scripts. Every compile runs tk.std.verifySSA on the
// wasm IR after each pass and on the machine IR (compileWasm's `verify`). Needs the system C compiler.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildHost } from '../src/native/build.ts';
import { runScriptNative } from '../src/spec/native.ts';
import { wasm, I } from './asm.ts';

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
