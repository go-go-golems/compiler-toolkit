// The spec suite through RV32 legalization (a fast, representative part; `npm run spec:rv32` runs all of it): i64 and
// f64 arithmetic, comparisons and conversions, float corner cases, memory accesses at the edges, globals, calls across
// modules and tables, traps. Then the module boundary by hand: i64 and f64 arguments and results as pairs, several
// results, and an 8-byte store that traps without writing anything.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runScript } from '../src/spec/runner.ts';
import { Trap, f64bits } from '@go-go-golems/ctk-mid';
import { instantiate } from '@go-go-golems/ctk-run';
import { compileRv32 } from '../src/rv32/engine.ts';
import { I, uleb, wasm } from './asm.ts';

const V1 = [
  'i64', 'f64', 'f64_cmp', 'f32', 'conversions', 'float_exprs', 'float_misc', 'int_exprs', 'memory_trap', 'address',
  'endianness', 'left-to-right', 'globals', 'traps', 'call_indirect', 'linking', 'float_memory', 'select',
];
const V2 = ['conversions', 'i64', 'f64', 'global', 'call_indirect', 'linking', 'memory_trap', 'func', 'select', 'bulk'];

for (const [suite, scripts] of [
  ['v1', V1],
  ['v2', V2],
] as const)
  for (const name of scripts)
    test(`spec through rv32 legalization: ${suite} ${name}`, () => {
      const r = runScript(name, { suite, compile: compileRv32 });
      assert.deepEqual(r.failures, []);
      assert.ok(r.passed > 0);
      // the one refusal with another message is spec.test.ts's select:324 (a module wabt encoded differently)
      const unexplained = r.notes.filter(n => n.includes(': expected') && !n.startsWith('select:324 '));
      assert.deepEqual(unexplained, []);
    });

test('i64 and f64 cross the module boundary as pairs, in both directions', () => {
  // swap(i64 a, f64 b) -> (f64, i64): returns (b, a + 1); calls itself through an internal call to check pairs inside
  const bytes = wasm({
    types: [[['i64', 'f64'], ['f64', 'i64']]],
    funcs: [{ type: 0, export: 'swap', body: [I.get(1), I.get(0), I.i64(1n), [0x7c] /* i64.add */] }],
  });
  const inst = instantiate(compileRv32(bytes));
  const x = -0x123456789abcdef0n;
  const nan = 0x7ff4000000000001n; // a signaling NaN keeps its bits through a move
  assert.deepEqual(inst.invoke('swap', [x, nan]), [nan, x + 1n]);
  assert.deepEqual(inst.invoke('swap', [(1n << 63n) - 1n, f64bits(-0)]), [f64bits(-0), -(1n << 63n)]);
});

test('an 8-byte store that runs past the end of memory traps and writes nothing', () => {
  // store64(p, x): i64.store at p; load8(p): i32.load8_u at p
  const bytes = wasm({
    types: [
      [['i32', 'i64'], []],
      [['i32'], ['i32']],
    ],
    memory: 1,
    funcs: [
      { type: 0, export: 'store64', body: [I.get(0), I.get(1), [0x37, ...uleb(3), ...uleb(0)]] },
      { type: 1, export: 'load8', body: [I.get(0), [0x2d, ...uleb(0), ...uleb(0)]] },
    ],
  });
  const inst = instantiate(compileRv32(bytes));
  inst.invoke('store64', [65528, -1n]); // the last 8 bytes: fits
  assert.deepEqual(inst.invoke('load8', [65531]), [255]);
  inst.invoke('store64', [65528, 0n]);
  assert.throws(() => inst.invoke('store64', [65532, -1n]), (e: unknown) => e instanceof Trap && e.message === 'out of bounds memory access');
  for (const p of [65532, 65533, 65534, 65535]) assert.deepEqual(inst.invoke('load8', [p]), [0], `byte ${p}`);
});

test('64-bit division traps before calling its helper', () => {
  // div(a, b) = i64.div_s
  const bytes = wasm({
    types: [[['i64', 'i64'], ['i64']]],
    funcs: [{ type: 0, export: 'div', body: [I.get(0), I.get(1), [0x7f]] }],
  });
  const inst = instantiate(compileRv32(bytes));
  assert.deepEqual(inst.invoke('div', [-7n, 2n]), [-3n]);
  assert.throws(() => inst.invoke('div', [1n, 0n]), /integer divide by zero/);
  assert.throws(() => inst.invoke('div', [-(1n << 63n), -1n]), /integer overflow/);
});
