// Saturating truncations of doubles (i32/i64.trunc_sat_f64_s, Wasm's nontrapping float-to-int conversions) at the edges:
// NaN, the infinities, -0, fractions, and each side of the integer range. x86-64 converts with one cvttsd2si and
// tells NaN and the high side apart only when it gives the integer indefinite (ctk-backend x64/emit.ts truncSat), so
// the values around the minimum, which is both a real result and the indefinite, matter most. The outcomes are the
// reference interpreter's, natively in both builds (differential.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/runtime.ts';
import { I, wasm } from './asm.ts';
import { outcomes, scriptAgrees } from './differential.ts';
import type { Calls } from './differential.ts';

const VALUES = [
  NaN, -NaN, Infinity, -Infinity, 0, -0, 1.5, -1.5, 0.99, -0.99,
  2147483647, 2147483647.9, 2147483648, -2147483648, -2147483648.9, -2147483649, 1e10, -1e10,
  2 ** 62, 2 ** 63, -(2 ** 63), -(2 ** 63) - 4096, 9.3e18, -9.3e18, 1e300, -1e300,
];
/** the k-th value (0 past the last): a chain of selects on the argument */
const valueOf = (): number[] => VALUES.reduce<number[]>((acc, x, k) => [...I.f64bits(x), ...acc, ...I.get(0), ...I.i32(k), 0x46 /* i32.eq */, ...I.select], [...I.f64bits(0)]);
const TRUNC_I32 = [0xfc, 0x02],
  TRUNC_I64 = [0xfc, 0x06];
const bytes = wasm({
  types: [[['i32'], ['i32']]],
  funcs: [
    { type: 0, export: 't32', body: [[...valueOf(), ...TRUNC_I32]] },
    { type: 0, export: 't64lo', body: [[...valueOf(), ...TRUNC_I64, ...I['i32.wrap_i64']]] },
    { type: 0, export: 't64hi', body: [[...valueOf(), ...TRUNC_I64, ...I.i64(32n), ...I['i64.shr_u'], ...I['i32.wrap_i64']]] },
  ],
});
const calls: Calls = VALUES.flatMap((_, k) => [['t32', k], ['t64lo', k], ['t64hi', k]] as Calls);
const reference = outcomes(compile(bytes), calls);

test('trunc_sat: the reference interpreter saturates', () => {
  const t32 = (k: number) => reference[3 * k] as { value: number };
  assert.equal(t32(0).value, 0);
  assert.equal(t32(2).value, 2147483647);
  assert.equal(t32(3).value, -2147483648);
  assert.equal(t32(14).value, -2147483648);
  assert.equal(t32(15).value, -2147483648);
  assert.equal(t32(11).value, 2147483647);
});

test('trunc_sat: same outcomes natively, both builds', () => scriptAgrees('trunc-sat', bytes, calls, reference));
