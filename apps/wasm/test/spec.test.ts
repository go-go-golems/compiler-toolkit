// A fast, representative part of the spec suite on the IR interpreter (`npm run spec` runs all of it): the binary
// format, integers and floats, control flow, unreachable code, memory and traps, linking, and from 2.0 bulk memory,
// reference types and tables, multi-value, sign extension and the saturating conversions. Every translated module is
// also checked with tk.std.verifySSA.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runScript } from '../src/spec/runner.ts';

const V1 = [
  'binary', 'binary-leb128', 'i32', 'i64', 'f32_bitwise', 'f64_cmp', 'conversions', 'float_exprs', 'block', 'br_table',
  'loop', 'if', 'select', 'unreached-invalid', 'unwind', 'memory_trap', 'traps', 'linking', 'imports', 'start',
];
const V2 = [
  'binary', 'bulk', 'memory_init', 'data', 'elem', 'table_copy', 'table_init', 'table_grow', 'ref_func', 'ref_null',
  'ref_is_null', 'select', 'i32', 'i64', 'conversions', 'func', 'block', 'br_table', 'fac', 'call_indirect', 'linking',
  'unreached-valid',
];

/**
 * Refusals whose message differs from the script's, and why. select:324 is `(select (result) …)`, "invalid result
 * arity" for the reference interpreter, but wabt encoded it as the untyped `select`, which is a type mismatch.
 */
const KNOWN_MISMATCHES = new Set(['select:324']);

for (const [suite, scripts] of [
  ['v1', V1],
  ['v2', V2],
] as const)
  for (const name of scripts)
    test(`spec ${suite} ${name}`, () => {
      const r = runScript(name, { suite });
      assert.deepEqual(r.failures, []);
      assert.ok(r.passed > 0);
      const unexplained = r.notes.filter(n => n.includes(': expected') && !KNOWN_MISMATCHES.has(n.split(' ')[0]));
      assert.deepEqual(unexplained, []);
    });
