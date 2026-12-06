// f32.test.ts — the emulator's binary32 arithmetic: RISC-V's NaN rules and flags, and correctly rounded results
// (binary64 then a rounding to binary32 is exact for +, -, *, / and sqrt of binary32 operands, so Math.fround of the
// double result is the reference for RNE).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { f32 } from '@go-go-golems/rv32';

const F = new Float32Array(1), U = new Uint32Array(F.buffer);
const v = (b: number) => ((U[0] = b), F[0]!);
const b = (x: number) => ((F[0] = x), U[0]!);

test('NaN results are canonical, signaling operands raise NV, fmin/fmax prefer the number', () => {
  f32.takeFlags();
  assert.equal(f32.fadd(0x7fc00123, b(1), 0), 0x7fc00000);
  assert.equal(f32.takeFlags(), 0);
  assert.equal(f32.fmul(0xff800001, b(1), 0), 0x7fc00000);
  assert.equal(f32.takeFlags(), f32.NV);
  assert.equal(f32.fsub(0x7f800000, 0x7f800000, 0), 0x7fc00000);
  assert.equal(f32.takeFlags(), f32.NV);
  assert.equal(f32.fminmax(0x7fc00000, b(2), false), b(2));
  assert.equal(f32.fminmax(0x80000000, 0, false), 0x80000000);
  assert.equal(f32.fminmax(0x80000000, 0, true), 0);
  assert.equal(f32.fdiv(b(1), 0, 0), 0x7f800000);
  assert.equal(f32.takeFlags(), f32.DZ);
  assert.equal(f32.toInt(0x7fc00000, 1, false), 0x7fffffff);
  assert.equal(f32.takeFlags(), f32.NV);
});

test('random operands: RNE results equal the double result rounded to binary32', () => {
  let s = 0x12345678;
  const r = () => ((s ^= s << 13), (s ^= s >>> 17), (s ^= s << 5), s >>> 0);
  for (let i = 0; i < 20000; i++) {
    const p = r(), q = i % 4 ? r() : (p ^ (r() & 0x807fffff)) >>> 0; // some with equal exponents (cancellation)
    if ((p & 0x7fffffff) > 0x7f800000 || (q & 0x7fffffff) > 0x7f800000) continue;
    const x = v(p), y = v(q);
    for (const [name, got, want] of [
      ['add', f32.fadd(p, q, 0), x + y], ['sub', f32.fsub(p, q, 0), x - y], ['mul', f32.fmul(p, q, 0), x * y],
      ['div', f32.fdiv(p, q, 0), x / y], ['sqrt', f32.fsqrt(p, 0), Math.sqrt(x)],
    ] as [string, number, number][]) {
      if (Number.isNaN(want)) assert.equal(got, 0x7fc00000, name);
      else assert.equal(got, b(Math.fround(want)), `${name}(0x${p.toString(16)}, 0x${q.toString(16)})`);
    }
  }
});
