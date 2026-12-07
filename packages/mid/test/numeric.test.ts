// The numeric semantics the wasm IR's eval lambdas use: NaN payloads kept by the bit operations, the canonical NaN
// from arithmetic, i64 as BigInt, conversions rounded once, traps.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BINARY, Trap, UNARY, f32bits, f64bits } from '@go-go-golems/ctk-mid';

const traps = (f: () => unknown, message: string) =>
  assert.throws(f, (e: unknown) => e instanceof Trap && e.message === message);

test('neg, abs, copysign and reinterpret keep a NaN payload, bit for bit', () => {
  const snan = 0x7fa00001; // a signalling NaN with a payload
  assert.equal(UNARY['f32.neg'](snan), 0xffa00001);
  assert.equal(UNARY['f32.abs'](0xffa00001), snan);
  assert.equal(BINARY['f32.copysign'](snan, 0x80000000), 0xffa00001);
  assert.equal(UNARY['i32.reinterpret_f32'](snan), snan | 0);
  assert.equal(UNARY['f32.reinterpret_i32'](snan | 0), snan);
  const dnan = 0x7ff4000000000001n;
  assert.equal(UNARY['f64.neg'](dnan), 0xfff4000000000001n);
  assert.equal(UNARY['f64.abs'](0xfff4000000000001n), dnan);
  assert.equal(BINARY['f64.copysign'](dnan, 0x8000000000000000n), 0xfff4000000000001n);
  assert.equal(UNARY['i64.reinterpret_f64'](0xfff4000000000001n), BigInt.asIntN(64, 0xfff4000000000001n));
});

test('arithmetic on NaN gives the canonical NaN', () => {
  assert.equal(BINARY['f32.add'](0x7fa00001, f32bits(1)), 0x7fc00000);
  assert.equal(BINARY['f32.div'](f32bits(0), f32bits(0)), 0x7fc00000);
  assert.equal(UNARY['f64.sqrt'](f64bits(-1)), 0x7ff8000000000000n);
  assert.equal(BINARY['f64.min'](0x7ff4000000000001n, f64bits(1)), 0x7ff8000000000000n);
});

test('min, max and nearest: signed zeros, ties to even', () => {
  assert.equal(BINARY['f32.min'](f32bits(0), f32bits(-0)), 0x80000000);
  assert.equal(BINARY['f32.max'](f32bits(-0), f32bits(0)), 0);
  assert.equal(UNARY['f64.nearest'](f64bits(2.5)), f64bits(2));
  assert.equal(UNARY['f64.nearest'](f64bits(3.5)), f64bits(4));
  assert.equal(UNARY['f64.nearest'](f64bits(-0.5)), f64bits(-0));
  assert.equal(UNARY['f64.nearest'](f64bits(4503599627370495.5)), f64bits(4503599627370496));
});

test('f32.convert_i64 rounds once (Number() then fround would round twice)', () => {
  // 2^60 + 2^36 + 1 is just above the midpoint of two f32s; as a double it is the midpoint itself
  const x = (1n << 60n) + (1n << 36n) + 1n;
  assert.equal(Math.fround(Number(x)), 2 ** 60); // double rounding: wrong
  assert.equal(UNARY['f32.convert_i64_s'](x), f32bits(2 ** 60 + 2 ** 37)); // right
  assert.equal(UNARY['f32.convert_i64_u'](-1n), f32bits(2 ** 64));
});

test('i64 is a signed 64-bit BigInt', () => {
  assert.equal(BINARY['i64.add'](0x7fffffffffffffffn, 1n), -0x8000000000000000n);
  assert.equal(BINARY['i64.div_u'](-1n, 2n), 0x7fffffffffffffffn);
  assert.equal(BINARY['i64.rem_s'](-0x8000000000000000n, -1n), 0n);
  assert.equal(BINARY['i64.rotl'](0x8000000000000001n - (1n << 64n), 1n), 3n);
  assert.equal(UNARY['i64.clz'](1n), 63n);
  assert.equal(UNARY['i64.ctz'](-0x8000000000000000n), 63n);
  assert.equal(UNARY['i64.popcnt'](-1n), 64n);
  assert.equal(BINARY['i64.lt_u'](-1n, 1n), 0);
});

test('traps: division, overflow, invalid conversion', () => {
  traps(() => BINARY['i32.div_s'](1, 0), 'integer divide by zero');
  traps(() => BINARY['i32.div_s'](-0x80000000, -1), 'integer overflow');
  traps(() => BINARY['i64.div_s'](-0x8000000000000000n, -1n), 'integer overflow');
  traps(() => UNARY['i32.trunc_f32_s'](0x7fc00000), 'invalid conversion to integer');
  traps(() => UNARY['i32.trunc_f32_s'](f32bits(2147483648)), 'integer overflow');
  assert.equal(UNARY['i32.trunc_f32_s'](f32bits(-2147483648)), -2147483648);
  traps(() => UNARY['i64.trunc_f64_u'](f64bits(-1)), 'integer overflow');
  assert.equal(UNARY['i64.trunc_f64_u'](f64bits(-0.9)), 0n);
  // the saturating ones do not trap
  assert.equal(UNARY['i32.trunc_sat_f32_u'](f32bits(-5)), 0);
  assert.equal(UNARY['i32.trunc_sat_f32_u'](f32bits(1e10)), -1);
  assert.equal(UNARY['i64.trunc_sat_f64_s'](0x7ff8000000000000n), 0n);
});
