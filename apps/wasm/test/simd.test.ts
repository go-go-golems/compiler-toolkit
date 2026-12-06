// SIMD (CTK-009 S1): the v128 representation, the lane semantics at their edges (saturation, shifts with large counts,
// NaNs, min/max with -0, conversions out of range, shuffles), two cases the spec suite cannot tell apart (nearest vs
// trunc on f64x2, extmul's low vs high half), and the path of a module through the decoder, the validator, the
// translator, the interpreter and the bounds legalization; the x86-64 and RV32 engines refuse SIMD modules.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/simd.ts';
import type { Shape, V128 } from '../src/simd.ts';
import { Trap, f32bits, f64bits, isNaN64 } from '../src/numeric.ts';
import { SIMD, simdName } from '../src/opcodes.ts';
import { CompileError, UnsupportedError, WASM1, usesSimd } from '../src/module.ts';
import type { Features } from '../src/module.ts';
import { decode } from '../src/binary.ts';
import { compile, instantiate } from '../src/runtime.ts';
import { boundsChecks } from '../src/backend/legalize.ts';
import { compileWasm } from '../src/backend/compile.ts';
import { compileRv32 } from '../src/rv32/engine.ts';
import { runScript } from '../src/spec/runner.ts';
import { I, simd, uleb, v128const, wasm } from './asm.ts';

const B = S.SIMD_BINARY,
  U = S.SIMD_UNARY,
  C = S.SIMD_COMPARE,
  SH = S.SIMD_SHIFT;
/** a v128 from the first lanes of a shape, the rest zero */
const of = (shape: Shape, xs: S.Lane[]): V128 => {
  const n = S.LANES[shape];
  const zero: S.Lane = shape === 'i64x2' || shape === 'f64x2' ? 0n : 0;
  return S.fromLanes(shape, [...xs, ...new Array(n - xs.length).fill(zero)]);
};
const F = (...xs: number[]) => of('f32x4', xs.map(x => f32bits(Math.fround(x))));
const D = (...xs: number[]) => of('f64x2', xs.map(f64bits));
const lanesU = (v: V128, shape: Shape, n = S.LANES[shape]) => S.lanes(v, shape, false).slice(0, n);
const lanesS = (v: V128, shape: Shape, n = S.LANES[shape]) => S.lanes(v, shape, true).slice(0, n);

test('a v128 is 16 frozen bytes; lanes are little-endian', () => {
  const v = S.fromLanes('i32x4', [0x04030201, -1, 0, 0x7fffffff]);
  assert.deepEqual(v.slice(0, 8), [1, 2, 3, 4, 255, 255, 255, 255]);
  assert.ok(Object.isFrozen(v) && S.isV128(v));
  assert.throws(() => {
    (v as number[])[0] = 9;
  }, TypeError);
  assert.deepEqual(lanesU(v, 'i16x8', 2), [0x0201, 0x0403]);
  assert.deepEqual(S.lanes(v, 'i64x2'), [-0xfbfcfdffn, 0x7fffffff00000000n]);
  assert.equal(S.lanes(v, 'i8x16')[4], -1);
  // operations make new values and leave their operands alone
  const w = B['i32x4.add'](v, v);
  assert.deepEqual(S.lanes(v, 'i32x4'), [0x04030201, -1, 0, 0x7fffffff]);
  assert.deepEqual(S.lanes(w, 'i32x4'), [0x08060402, -2, 0, -2]);
});

test('saturating arithmetic stops at the lane range; avgr rounds up; q15mulr saturates its one overflow', () => {
  assert.deepEqual(lanesS(B['i8x16.add_sat_s'](of('i8x16', [127, -128, 100, -100]), of('i8x16', [1, -1, 100, -100])), 'i8x16', 4), [127, -128, 127, -128]);
  assert.deepEqual(lanesU(B['i8x16.add_sat_u'](of('i8x16', [255, 200, 1]), of('i8x16', [1, 100, 1])), 'i8x16', 3), [255, 255, 2]);
  assert.deepEqual(lanesS(B['i8x16.sub_sat_s'](of('i8x16', [-128, 127]), of('i8x16', [1, -1])), 'i8x16', 2), [-128, 127]);
  assert.deepEqual(lanesU(B['i8x16.sub_sat_u'](of('i8x16', [0, 5]), of('i8x16', [1, 3])), 'i8x16', 2), [0, 2]);
  assert.deepEqual(lanesS(B['i16x8.add_sat_s'](of('i16x8', [32767, -32768]), of('i16x8', [1, -1])), 'i16x8', 2), [32767, -32768]);
  assert.deepEqual(lanesU(B['i16x8.add_sat_u'](of('i16x8', [65535]), of('i16x8', [1])), 'i16x8', 1), [65535]);
  assert.deepEqual(lanesU(B['i8x16.avgr_u'](of('i8x16', [255, 1, 0]), of('i8x16', [0, 2, 0])), 'i8x16', 3), [128, 2, 0]);
  assert.deepEqual(
    lanesS(B['i16x8.q15mulr_sat_s'](of('i16x8', [-32768, 16384, -32768, 1]), of('i16x8', [-32768, 16384, 32767, 1])), 'i16x8', 4),
    [32767, 8192, -32767, 0],
  );
  // narrow: signed input lanes, saturated to the signed or the unsigned range
  assert.deepEqual(lanesS(B['i8x16.narrow_i16x8_s'](of('i16x8', [300, -300, 127, -129]), of('i16x8', [])), 'i8x16', 4), [127, -128, 127, -128]);
  assert.deepEqual(lanesU(B['i8x16.narrow_i16x8_u'](of('i16x8', [300, -1, 255, 256]), of('i16x8', [])), 'i8x16', 4), [255, 0, 255, 255]);
  assert.deepEqual(lanesU(B['i16x8.narrow_i32x4_u'](of('i32x4', [70000, -5]), of('i32x4', [65535])), 'i16x8'), [65535, 0, 0, 0, 65535, 0, 0, 0]);
  // abs and neg wrap at the most negative lane; dot wraps its one overflow
  assert.deepEqual(lanesS(U['i8x16.abs'](of('i8x16', [-128, -5])), 'i8x16', 2), [-128, 5]);
  assert.deepEqual(S.lanes(U['i64x2.neg'](of('i64x2', [-(1n << 63n), 1n])), 'i64x2'), [-(1n << 63n), -1n]);
  assert.deepEqual(lanesS(B['i32x4.dot_i16x8_s'](of('i16x8', [-32768, -32768, 3, 4]), of('i16x8', [-32768, -32768, 5, 6])), 'i32x4', 2), [-(2 ** 31), 39]);
});

test('shift counts are taken modulo the lane width', () => {
  assert.deepEqual(lanesS(SH['i8x16.shl'](of('i8x16', [1, 1]), 9), 'i8x16', 1), [2]);
  assert.deepEqual(lanesS(SH['i8x16.shl'](of('i8x16', [1]), 8), 'i8x16', 1), [1]);
  assert.deepEqual(lanesS(SH['i8x16.shr_s'](of('i8x16', [-128]), 7), 'i8x16', 1), [-1]);
  assert.deepEqual(lanesS(SH['i8x16.shr_u'](of('i8x16', [-128]), 15), 'i8x16', 1), [1]);
  assert.deepEqual(lanesU(SH['i16x8.shr_u'](of('i16x8', [-1]), 17), 'i16x8', 1), [0x7fff]);
  assert.deepEqual(lanesS(SH['i32x4.shl'](of('i32x4', [1]), 33), 'i32x4', 1), [2]);
  assert.deepEqual(lanesS(SH['i32x4.shr_s'](of('i32x4', [-8]), -1), 'i32x4', 1), [-1]);
  assert.deepEqual(lanesS(SH['i32x4.shr_u'](of('i32x4', [-8]), 63), 'i32x4', 1), [1]);
  assert.deepEqual(S.lanes(SH['i64x2.shl'](of('i64x2', [1n, 3n]), 67), 'i64x2'), [8n, 24n]);
  assert.deepEqual(S.lanes(SH['i64x2.shr_s'](of('i64x2', [-16n]), 65), 'i64x2'), [-8n, 0n]);
  assert.deepEqual(S.lanes(SH['i64x2.shr_u'](of('i64x2', [-1n]), 127), 'i64x2'), [1n, 0n]);
});

test('float lanes: the canonical NaN from arithmetic, payloads kept by neg and abs, pmin and pmax return an operand', () => {
  const snan = 0x7fa00001; // a signalling NaN with a payload
  const canon32 = (x: number) => (x & 0x7fffffff) === 0x7fc00000;
  const nanv = of('f32x4', [snan, 0x7f800001, f32bits(1), 0]);
  assert.ok(lanesU(B['f32x4.add'](nanv, F(1, 1, NaN, 0)), 'f32x4', 3).every(x => canon32(x as number)));
  assert.ok(canon32(lanesU(U['f32x4.sqrt'](F(-1)), 'f32x4', 1)[0] as number));
  assert.ok(canon32(lanesU(B['f32x4.min'](nanv, F(1)), 'f32x4', 1)[0] as number));
  assert.ok(canon32(lanesU(B['f32x4.max'](F(1), nanv), 'f32x4', 1)[0] as number));
  assert.deepEqual(lanesU(U['f32x4.neg'](nanv), 'f32x4', 1), [0xffa00001]);
  assert.deepEqual(lanesU(U['f32x4.abs'](of('f32x4', [0xffa00001])), 'f32x4', 1), [snan]);
  assert.deepEqual(lanesU(B['f32x4.pmin'](nanv, F(1, 1)), 'f32x4', 2), [snan, 0x7f800001]);
  assert.deepEqual(lanesU(B['f32x4.pmin'](F(1), nanv), 'f32x4', 1), [f32bits(1)]);
  assert.deepEqual(lanesU(B['f32x4.pmax'](nanv, F(1)), 'f32x4', 1), [snan]);
  // comparisons: false with a NaN, except ne; f64 lanes give 64-bit masks
  assert.deepEqual(lanesU(C['f64x2.eq'](D(NaN, 1), D(NaN, 1)), 'i64x2'), [0n, 0xffffffffffffffffn]);
  assert.deepEqual(lanesU(C['f64x2.ne'](D(NaN, 1), D(NaN, 1)), 'i64x2'), [0xffffffffffffffffn, 0n]);
  assert.deepEqual(lanesU(C['f32x4.lt'](F(-0, 1, NaN), F(0, 2, 1)), 'i32x4', 3), [0, 0xffffffff, 0]);
  // promote and demote: a NaN stays a quiet NaN; demote zeroes the upper half
  const p = lanesU(U['f64x2.promote_low_f32x4'](nanv), 'f64x2')[0] as bigint;
  assert.ok(isNaN64(p) && (p & 0x0008000000000000n) !== 0n);
  const d = lanesU(U['f32x4.demote_f64x2_zero'](of('f64x2', [0x7ff4000000000001n, f64bits(1.5)])), 'f32x4');
  assert.ok(canon32(d[0] as number));
  assert.deepEqual(d.slice(1), [f32bits(1.5), 0, 0]);
});

test('min and max order -0 below +0; pmin and pmax do not', () => {
  const pz = 0,
    nz = 0x80000000;
  const a = of('f32x4', [pz, nz, nz, pz]),
    b = of('f32x4', [nz, pz, nz, pz]);
  assert.deepEqual(lanesU(B['f32x4.min'](a, b), 'f32x4'), [nz, nz, nz, pz]);
  assert.deepEqual(lanesU(B['f32x4.max'](a, b), 'f32x4'), [pz, pz, nz, pz]);
  // -0 < +0 is false: pmin and pmax return their first operand
  assert.deepEqual(lanesU(B['f32x4.pmin'](a, b), 'f32x4'), [pz, nz, nz, pz]);
  assert.deepEqual(lanesU(B['f32x4.pmax'](a, b), 'f32x4'), [pz, nz, nz, pz]);
  assert.deepEqual(lanesU(B['f64x2.min'](D(0, -0), D(-0, 0)), 'f64x2'), [f64bits(-0), f64bits(-0)]);
  assert.deepEqual(lanesU(B['f64x2.max'](D(0, -0), D(-0, 0)), 'f64x2'), [0n, 0n]);
});

test('conversions out of range saturate; unsigned conversions read lanes unsigned', () => {
  assert.deepEqual(lanesS(U['i32x4.trunc_sat_f32x4_s'](F(NaN, 3e9, -3e9, -1.9)), 'i32x4'), [0, 2147483647, -2147483648, -1]);
  assert.deepEqual(lanesU(U['i32x4.trunc_sat_f32x4_u'](F(NaN, 5e9, -1.5, 4294967040)), 'i32x4'), [0, 4294967295, 0, 4294967040]);
  assert.deepEqual(lanesS(U['i32x4.trunc_sat_f64x2_s_zero'](D(1e10, -1e10)), 'i32x4'), [2147483647, -2147483648, 0, 0]);
  assert.deepEqual(lanesU(U['i32x4.trunc_sat_f64x2_u_zero'](D(-1, 4294967295.9)), 'i32x4'), [0, 4294967295, 0, 0]);
  assert.deepEqual(lanesU(U['f32x4.convert_i32x4_u'](of('i32x4', [-1, 16777217])), 'f32x4', 2), [f32bits(4294967296), f32bits(16777216)]);
  assert.deepEqual(lanesU(U['f32x4.convert_i32x4_s'](of('i32x4', [-1, 16777217])), 'f32x4', 2), [f32bits(-1), f32bits(16777216)]);
  assert.deepEqual(lanesU(U['f64x2.convert_low_i32x4_u'](of('i32x4', [-1, -2, 7, 7])), 'f64x2'), [f64bits(4294967295), f64bits(4294967294)]);
  assert.deepEqual(lanesU(U['f64x2.convert_low_i32x4_s'](of('i32x4', [-1, -2, 7, 7])), 'f64x2'), [f64bits(-1), f64bits(-2)]);
  // extend: low and high halves, signed and unsigned
  const x = of('i8x16', [-1, 2, 3, 4, 5, 6, 7, 8, -128, 10, 11, 12, 13, 14, 15, 16]);
  assert.deepEqual(lanesS(U['i16x8.extend_low_i8x16_s'](x), 'i16x8', 2), [-1, 2]);
  assert.deepEqual(lanesS(U['i16x8.extend_high_i8x16_u'](x), 'i16x8', 2), [128, 10]);
  assert.deepEqual(S.lanes(U['i64x2.extend_high_i32x4_u'](of('i32x4', [0, 0, -1, -2])), 'i64x2'), [4294967295n, 4294967294n]);
  assert.deepEqual(lanesS(U['i16x8.extadd_pairwise_i8x16_s'](x), 'i16x8', 5), [1, 7, 11, 15, -118]);
  assert.deepEqual(lanesS(U['i32x4.extadd_pairwise_i16x8_u'](of('i16x8', [65535, 65535])), 'i32x4', 1), [131070]);
});

test('shuffle picks bytes of both operands; swizzle gives 0 for an index out of range', () => {
  const a = S.v128(Array.from({ length: 16 }, (_, i) => i)),
    b = S.v128(Array.from({ length: 16 }, (_, i) => 100 + i));
  const idx = [31, 0, 16, 15, 1, 17, 2, 18, 3, 19, 4, 20, 5, 21, 6, 22];
  assert.deepEqual([...S.shuffle(a, b, idx)], [115, 0, 100, 15, 1, 101, 2, 102, 3, 103, 4, 104, 5, 105, 6, 106]);
  const sel = S.v128([0, 15, 16, 255, 0x80, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.deepEqual([...B['i8x16.swizzle'](a, sel)], [0, 15, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.deepEqual([...S.bitselect(S.v128(new Array(16).fill(0xf0)), S.v128(new Array(16).fill(0x0f)), S.v128(new Array(16).fill(0xcc)))].slice(0, 1), [0xc3]);
  // bitmask: bit i is the sign of lane i
  assert.equal(S.SIMD_TEST['i8x16.bitmask'](of('i8x16', [-1, 0, -128, 1])), 0b101);
  assert.equal(S.SIMD_TEST['i64x2.bitmask'](of('i64x2', [1n, -1n])), 0b10);
  assert.equal(S.SIMD_TEST['i16x8.all_true'](of('i16x8', [1, 1, 1, 1, 1, 1, 1, 0])), 0);
  assert.equal(S.SIMD_TEST['v128.any_true'](of('i64x2', [0n, 1n << 63n])), 1);
});

test('nearest rounds ties to even and extmul reads the right half (cases the spec suite cannot tell apart)', () => {
  // simd_f64x2_rounding's values give the same result under trunc; its extmul tests have uniform lanes
  assert.deepEqual(lanesU(U['f64x2.nearest'](D(1.5, 2.5)), 'f64x2'), [f64bits(2), f64bits(2)]);
  assert.deepEqual(lanesU(U['f64x2.nearest'](D(-2.5, 0.7)), 'f64x2'), [f64bits(-2), f64bits(1)]);
  assert.deepEqual(lanesU(U['f32x4.nearest'](F(0.5, 1.5, -1.5, 2.7)), 'f32x4'), [0, 2, -2, 3].map(x => f32bits(x)));
  const a = of('i16x8', [1, 2, 3, 4, 5, 6, 7, -8]),
    b = of('i16x8', [10, 11, 12, 13, 14, 15, 16, 17]);
  assert.deepEqual(lanesS(B['i32x4.extmul_low_i16x8_s'](a, b), 'i32x4'), [10, 22, 36, 52]);
  assert.deepEqual(lanesS(B['i32x4.extmul_high_i16x8_s'](a, b), 'i32x4'), [70, 90, 112, -136]);
  assert.deepEqual(lanesU(B['i32x4.extmul_high_i16x8_u'](a, b), 'i32x4', 4).slice(3), [65528 * 17]);
  const c = of('i8x16', [0, 0, 0, 0, 0, 0, 0, 0, -1, 2]);
  assert.deepEqual(lanesU(B['i16x8.extmul_high_i8x16_u'](c, c), 'i16x8', 2), [65025, 4]);
  assert.deepEqual(lanesS(B['i16x8.extmul_high_i8x16_s'](c, c), 'i16x8', 2), [1, 4]);
  assert.deepEqual(S.lanes(B['i64x2.extmul_high_i32x4_s'](of('i32x4', [0, 0, -1, 2 ** 31 - 1]), of('i32x4', [0, 0, 5, 2 ** 31 - 1])), 'i64x2'), [
    -5n,
    (2n ** 31n - 1n) ** 2n,
  ]);
});

test('every SIMD instruction is an op of its family, and simdName gives its Wasm name back', () => {
  assert.equal(SIMD.size, 236);
  for (const [name, s] of SIMD) assert.equal(simdName(s.kind, s.attrs), name);
  const kinds = new Set([...SIMD.values()].map(s => s.kind));
  assert.equal(kinds.size, 18);
});

// ------------------------------------------------------------------ a module through the whole front end
const M = 0x00; // memarg flags: v128.store with align=16 (2^4)
const simdModule = () =>
  wasm({
    types: [
      [['i32', 'i32'], ['i32']], // 0: sum
      [['v128'], ['v128']], // 1: id
      [['i32'], ['i64']], // 2: lane
      [['i32'], []], // 3: store
      [['i32'], ['i32']], // 4: load8
      [[], ['i32']], // 5: zero
    ],
    memory: 1,
    funcs: [
      // sum(a, b) = i32x4.extract_lane 2 (i32x4.add (i32x4.splat a) (i32x4.splat b))
      { type: 0, export: 'sum', body: [I.get(0), simd('i32x4.splat'), I.get(1), simd('i32x4.splat'), simd('i32x4.add'), simd('i32x4.extract_lane', 2)] },
      { type: 1, export: 'id', body: [I.get(0)] },
      // lane(p) = i64x2.extract_lane 1 (v128.load64_lane align=8 lane=1 (p, v128.const 0))
      { type: 2, export: 'lane', body: [I.get(0), v128const(new Array(16).fill(0)), simd('v128.load64_lane', 3, ...uleb(0), 1), simd('i64x2.extract_lane', 1)] },
      // store(p) = v128.store (p, v128.const 1 … 16)
      { type: 3, export: 'store', body: [I.get(0), v128const(Array.from({ length: 16 }, (_, i) => i + 1)), simd('v128.store', 4, ...uleb(M))] },
      { type: 4, export: 'load8', body: [I.get(0), [0x2d, 0x00, 0x00]] },
      // zero() = v128.any_true of a v128 local, which starts at zero
      { type: 5, export: 'zero', locals: ['v128'], body: [I.get(0), simd('v128.any_true')] },
    ],
  });

test('a SIMD module decodes, validates, translates and runs on the interpreter', () => {
  const c = compile(simdModule());
  const inst = instantiate(c);
  assert.deepEqual(inst.invoke('sum', [40, 2]), [42]);
  const v = S.fromLanes('i32x4', [1, 2, 3, -4]);
  const [r] = inst.invoke('id', [v]);
  assert.ok(S.isV128(r) && S.sameV128(r as V128, v));
  inst.invoke('store', [65520]); // the last 16 bytes: fits
  assert.deepEqual(inst.invoke('load8', [65535]), [16]);
  assert.deepEqual(inst.invoke('lane', [65528]), [0x100f0e0d0c0b0a09n]);
  assert.deepEqual(inst.invoke('zero', []), [0]);
  // printed as Wasm writes the instructions
  const printed = String(c.ir.fn('f2'));
  assert.match(printed, /v128\.load64_lane %\w+, %\w+, align=8, 1/);
  assert.match(String(c.ir.fn('f0')), /i32x4\.add %\w+, %\w+/);
});

test('a v128 access that runs past the end of memory traps and writes nothing, also with explicit checks', () => {
  for (const checked of [false, true]) {
    const c = compile(simdModule());
    if (checked) {
      c.ir.apply(boundsChecks);
      // one check per access, as wide as the access
      const checks = c.ir.fn('f2').values('mem.check');
      assert.deepEqual(
        checks.map(v => v.attrs.bytes),
        [8],
      );
      assert.deepEqual(
        c.ir.fn('f3').values('mem.check').map(v => v.attrs.bytes),
        [16],
      );
    }
    const inst = instantiate(c);
    const oob = (e: unknown) => e instanceof Trap && e.message === 'out of bounds memory access';
    assert.throws(() => inst.invoke('store', [65521]), oob);
    for (let p = 65521; p < 65536; p++) assert.deepEqual(inst.invoke('load8', [p]), [0], `byte ${p}`);
    assert.throws(() => inst.invoke('lane', [65529]), oob);
    assert.throws(() => inst.invoke('store', [-1]), oob);
  }
});

test('the validator checks lane indices, alignment and types; the decoder refuses unknown SIMD opcodes', () => {
  const one = (params: ('i32' | 'v128')[], results: ('i32' | 'v128')[], body: number[][]) =>
    wasm({ types: [[params, results]], memory: 1, funcs: [{ type: 0, body }] });
  const refuses = (bytes: Uint8Array, kind: 'malformed' | 'invalid', message: string, v1 = false) =>
    assert.throws(
      () => compile(bytes, v1 ? WASM1 : undefined),
      (e: unknown) => e instanceof CompileError && e.kind === kind && e.message.startsWith(message),
    );
  refuses(one(['v128'], ['i32'], [I.get(0), simd('i32x4.extract_lane', 4)]), 'invalid', 'invalid lane index');
  refuses(one(['v128'], ['i32'], [I.get(0), simd('i8x16.extract_lane_u', 16)]), 'invalid', 'invalid lane index');
  refuses(one(['v128'], ['v128'], [I.get(0), I.get(0), simd('i8x16.shuffle', ...new Array(15).fill(0), 32)]), 'invalid', 'invalid lane index');
  refuses(one(['i32'], ['v128'], [I.get(0), simd('v128.load64_splat', 4, 0)]), 'invalid', 'alignment must not be larger than natural');
  refuses(one(['i32', 'v128'], ['v128'], [I.get(0), I.get(1), simd('v128.load8_lane', 1, 0, 0)]), 'invalid', 'alignment must not be larger than natural');
  refuses(one(['i32'], ['v128'], [I.get(0), I.get(0), simd('i32x4.add')]), 'invalid', 'type mismatch');
  refuses(one(['v128'], ['i32'], [I.get(0)]), 'invalid', 'type mismatch');
  refuses(one(['v128'], ['v128'], [I.get(0), [0xfd, 0x9a, 0x01]]), 'malformed', 'illegal opcode');
  // Wasm 1.0 has no v128 and no 0xFD prefix
  refuses(one(['v128'], ['v128'], [I.get(0)]), 'malformed', 'malformed value type', true);
  refuses(wasm({ types: [[[], ['i32']]], funcs: [{ type: 0, body: [v128const(new Array(16).fill(0)), simd('v128.any_true')] }] }), 'malformed', 'illegal opcode', true);
});

test('the x86-64 backend refuses SIMD modules as unsupported; RV32 legalization runs them (CTK-009 S3)', () => {
  const bytes = simdModule();
  const unsupported = (e: unknown) => e instanceof UnsupportedError && /SIMD/.test(e.message);
  assert.throws(() => compileWasm(bytes), unsupported);
  compileRv32(bytes);
  assert.ok(usesSimd(decode(bytes)));
  // a v128 local alone, or a SIMD instruction alone, makes a module SIMD
  const local = wasm({ types: [[[], []]], funcs: [{ type: 0, locals: ['v128'], body: [] }] });
  const instr = wasm({ types: [[[], ['i32']]], funcs: [{ type: 0, body: [v128const(new Array(16).fill(0)), simd('v128.any_true')] }] });
  const scalar = wasm({ types: [[['i32'], ['i32']]], funcs: [{ type: 0, body: [I.get(0)] }] });
  assert.deepEqual([local, instr, scalar].map(b => usesSimd(decode(b))), [true, true, false]);
  // in the spec runner, with an engine that refuses SIMD: the invalid modules are still refused by the front end, the
  // rest is counted as unsupported; RV32 legalization runs the whole script (test/rv32-simd.test.ts tests it further)
  const refusing = (b: Uint8Array, f?: Features) => {
    const c = compile(b, f); // decodes and validates: an invalid module is refused as such first
    if (usesSimd(c.module)) throw new UnsupportedError('SIMD (v128) is not supported by this engine');
    return c;
  };
  const r = runScript('simd_lane', { suite: 'v2', compile: refusing });
  assert.deepEqual(r.failures, []);
  assert.ok(r.passed > 0 && r.unsupported > 0, `passed ${r.passed}, unsupported ${r.unsupported}`);
  const rv = runScript('simd_lane', { suite: 'v2', compile: compileRv32 });
  assert.deepEqual(rv.failures, []);
  assert.ok(rv.passed > r.passed && rv.unsupported === 0, `passed ${rv.passed}, unsupported ${rv.unsupported}`);
});
