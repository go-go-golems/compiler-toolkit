// The RISC-V meanings of the legalized IR's target ops (src/rv32/legal/riscv.ts), against the results the RISC-V
// unprivileged spec gives: M's division table (section "Division Operations"), F's fcvt rounding and saturation table,
// fmin/fmax with NaNs and signed zeros, comparisons and sign injection. The differential test checks how the passes
// compose these ops; this one checks the ops themselves, so the evals can be swapped for packages/rv32's emulator.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { f32bits } from '@go-go-golems/ctk-mid';
import { div, divu, fcmp, fcvtSW, fcvtWS, fminmax, fsgnj, fsgnjn, fsgnjx, mulh, mulhu, rem, remu } from '../src/rv32/legal/riscv.ts';
import type { RoundingMode } from '../src/rv32/legal/riscv.ts';

const MIN = -0x80000000,
  MAX = 0x7fffffff;
const f = (x: number) => f32bits(Math.fround(x));
const NAN = 0x7fc00000,
  SNAN = 0x7fa00000,
  INF = 0x7f800000,
  NINF = 0xff800000;

test('M: division by zero and overflow do not trap', () => {
  // the spec's table: x/0 = -1 (all ones), x%0 = x; signed overflow: INT_MIN/-1 = INT_MIN, INT_MIN%-1 = 0
  assert.deepEqual([div(7, 0), divu(7, 0), rem(7, 0), remu(7, 0)], [-1, -1, 7, 7]);
  assert.deepEqual([div(MIN, -1), rem(MIN, -1)], [MIN, 0]);
  assert.deepEqual([div(-7, 2), rem(-7, 2), div(7, -2), rem(7, -2)], [-3, -1, -3, 1]); // toward zero, sign of dividend
  assert.deepEqual([divu(-1, 2), remu(-1, 2)], [0x7fffffff, 1]);
});

test('M: the high word of products', () => {
  assert.deepEqual([mulh(-1, -1), mulh(-1, 1), mulh(MIN, MIN), mulh(MAX, MAX)], [0, -1, 0x40000000, 0x3fffffff]);
  assert.deepEqual([mulhu(-1, -1), mulhu(-1, 2), mulhu(0x10000, 0x10000)], [-2, 1, 1]);
});

test('F: fcvt.w.s and fcvt.wu.s round with the static mode and saturate', () => {
  const modes: RoundingMode[] = ['rne', 'rtz', 'rdn', 'rup', 'rmm'];
  const table: [number, number[]][] = [
    [2.5, [2, 2, 2, 3, 3]],
    [-2.5, [-2, -2, -3, -2, -3]],
    [3.5, [4, 3, 3, 4, 4]],
    [-0.5, [0, 0, -1, 0, -1]],
    [0.4, [0, 0, 0, 1, 0]],
    [1e-40, [0, 0, 0, 1, 0]],
  ];
  for (const [x, want] of table)
    assert.deepEqual(
      modes.map(m => fcvtWS(f(x), m, false)),
      want,
      `fcvt.w.s ${x}`,
    );
  // out of range and NaN (spec table: NaN and +inf give 2^31-1, -inf gives -2^31; unsigned: NaN, +inf 2^32-1; -inf 0)
  assert.deepEqual([NAN, SNAN, INF, NINF, f(3e9), f(-3e9)].map(x => fcvtWS(x, 'rtz', false)), [MAX, MAX, MAX, MIN, MAX, MIN]);
  assert.deepEqual([NAN, INF, NINF, f(5e9), f(-1), f(-0.5)].map(x => fcvtWS(x, 'rtz', true)), [-1, -1, 0, -1, 0, 0]);
  assert.equal(fcvtWS(f(2147483520), 'rtz', false), 2147483520); // the largest f32 below 2^31
  assert.equal(fcvtWS(f(-(2 ** 31)), 'rtz', false), MIN);
  assert.equal(fcvtWS(f(4294967040), 'rtz', true), -256); // 2^32 - 256 as a signed word
  assert.equal(fcvtWS(f(-0.5), 'rdn', true), 0); // rounds to -1: out of range for unsigned, saturates to 0
});

test('F: fcvt.s.w and fcvt.s.wu round to nearest, ties to even', () => {
  assert.equal(fcvtSW(16777217, false), f(16777216));
  assert.equal(fcvtSW(16777219, false), f(16777220));
  assert.equal(fcvtSW(-1, true), f(4294967296));
  assert.equal(fcvtSW(-1, false), f(-1));
  assert.equal(fcvtSW(0, false), 0); // +0, never -0
});

test('F: fmin.s and fmax.s return the other operand of a NaN; -0 < +0', () => {
  assert.equal(fminmax(NAN, f(1), false), f(1));
  assert.equal(fminmax(f(1), SNAN, true), f(1));
  assert.equal(fminmax(SNAN, NAN, false), NAN); // two NaNs: the canonical NaN
  assert.equal(fminmax(0x80000000, 0, false), 0x80000000);
  assert.equal(fminmax(0x80000000, 0, true), 0);
  assert.equal(fminmax(f(-2), f(3), false), f(-2));
  assert.equal(fminmax(f(-2), f(3), true), f(3));
});

test('F: comparisons give 0 for a NaN; sign injection keeps the payload', () => {
  assert.deepEqual([fcmp(NAN, NAN, 'eq'), fcmp(NAN, f(1), 'lt'), fcmp(f(1), NAN, 'le')], [0, 0, 0]);
  assert.deepEqual([fcmp(0x80000000, 0, 'eq'), fcmp(0x80000000, 0, 'lt'), fcmp(0x80000000, 0, 'le')], [1, 0, 1]);
  const payload = 0x7fa12345;
  assert.equal(fsgnjn(payload, payload), 0xffa12345); // neg
  assert.equal(fsgnjx(0xffa12345, 0xffa12345), payload); // abs
  assert.equal(fsgnj(payload, f(-1)), 0xffa12345); // copysign
});
