// simd.ts — the meaning of Wasm's 128-bit SIMD instructions (fixed-width SIMD, part of Wasm 2.0), on the values the
// wasm IR's eval lambdas carry; numeric.ts is the same for the scalar instructions, and the float lanes reuse it.
//
// A v128 value is a frozen array of its 16 bytes (numbers 0…255), byte 0 first, as in memory: lane i of a shape with
// n-byte lanes is bytes i·n … i·n+n-1, little-endian. Values are immutable: every operation makes a new array, and the
// array is frozen, so code that writes into an operand fails instead of changing a value something else still reads.
// The representation does not depend on the host's byte order.
//
// A lane read out of a value has numeric.ts's scalar representation: i8 and i16 lanes are numbers, read signed or
// unsigned as the instruction says; i32 a number (signed, or u32 when read unsigned); i64 a BigInt (signed, or u64);
// f32 its bits as a u32 number; f64 its bits as a u64 BigInt. Writing a lane truncates it to the lane's width, so
// wrapping arithmetic writes its exact result and the truncation does the wrap.
//
// The float lane operations are numeric.ts's scalar operations, lane by lane, so their NaNs are numeric.ts's: the
// canonical NaN from arithmetic (a correct result for every input, spec 4.3.3), payloads kept by neg and abs. pmin and
// pmax return one of their operands, bits and all.
//
// The tables below are keyed by the instruction's Wasm name (`i8x16.add_sat_s`), one table per IR op kind
// (ir.ts): v128.unop, v128.binop, v128.compare, v128.shift, v128.test. opcodes.ts derives the instruction set's
// families from them.

import { BINARY, UNARY, f32, f64 } from './numeric.ts';

/** a v128 value: its 16 bytes, frozen */
export type V128 = readonly number[];
/** a lane shape */
export type Shape = 'i8x16' | 'i16x8' | 'i32x4' | 'i64x2' | 'f32x4' | 'f64x2';
/** a lane, in numeric.ts's representation of its scalar type */
export type Lane = number | bigint;

export const LANES: Readonly<Record<Shape, number>> = { i8x16: 16, i16x8: 8, i32x4: 4, i64x2: 2, f32x4: 4, f64x2: 2 };
export const SHAPES = Object.keys(LANES) as Shape[];
export const isShape = (s: string): s is Shape => Object.prototype.hasOwnProperty.call(LANES, s);
/** the width of a shape's lanes in bytes */
export const laneBytes = (s: Shape): number => 16 / LANES[s];
/** the scalar type of a shape's lanes, as splat takes it and extract_lane gives it (i8 and i16 lanes are i32s) */
export const LANE_TYPE: Readonly<Record<Shape, 'i32' | 'i64' | 'f32' | 'f64'>> = {
  i8x16: 'i32',
  i16x8: 'i32',
  i32x4: 'i32',
  i64x2: 'i64',
  f32x4: 'f32',
  f64x2: 'f64',
};

/** a v128 from 16 bytes, each taken modulo 256 */
export function v128(bytes: ArrayLike<number>): V128 {
  const out = new Array<number>(16);
  for (let i = 0; i < 16; i++) out[i] = bytes[i] & 255;
  return Object.freeze(out);
}
export const V128_ZERO: V128 = v128(new Array(16).fill(0));
/** whether x is a v128 value: a frozen array of 16 numbers (a call's tuple of results is not frozen) */
export const isV128 = (x: unknown): x is V128 => Array.isArray(x) && x.length === 16 && Object.isFrozen(x);
export const sameV128 = (a: V128, b: V128): boolean => a.every((x, i) => x === b[i]);

// ------------------------------------------------------------------ lanes
/** bytes i … i+3 as a signed i32 */
const word = (v: V128, i: number): number => v[i] | (v[i + 1] << 8) | (v[i + 2] << 16) | (v[i + 3] << 24);

/** lane i of v; `signed` chooses how integer lanes read (float lanes are bits either way) */
export function lane(v: V128, shape: Shape, i: number, signed = true): Lane {
  switch (shape) {
    case 'i8x16': {
      const b = v[i];
      return signed ? (b << 24) >> 24 : b;
    }
    case 'i16x8': {
      const h = v[2 * i] | (v[2 * i + 1] << 8);
      return signed ? (h << 16) >> 16 : h;
    }
    case 'i32x4': {
      const w = word(v, 4 * i);
      return signed ? w : w >>> 0;
    }
    case 'f32x4':
      return word(v, 4 * i) >>> 0;
    case 'i64x2':
    case 'f64x2': {
      const u = (BigInt(word(v, 8 * i + 4) >>> 0) << 32n) | BigInt(word(v, 8 * i) >>> 0);
      return shape === 'i64x2' && signed ? BigInt.asIntN(64, u) : u;
    }
  }
}
/** every lane of v */
export function lanes(v: V128, shape: Shape, signed = true): Lane[] {
  const out: Lane[] = new Array(LANES[shape]);
  for (let i = 0; i < out.length; i++) out[i] = lane(v, shape, i, signed);
  return out;
}
/** the v128 with these lanes (all of them), each truncated to the lane width; 64-bit lanes are BigInts */
export function fromLanes(shape: Shape, xs: readonly Lane[]): V128 {
  const n = laneBytes(shape);
  if (xs.length !== LANES[shape]) throw new Error(`fromLanes: ${shape} has ${LANES[shape]} lanes, got ${xs.length}`);
  const out = new Array<number>(16);
  const put = (at: number, x: number, k: number) => {
    for (let j = 0; j < k; j++) out[at + j] = (x >>> (8 * j)) & 255;
  };
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i];
    if (n === 8) {
      if (typeof x !== 'bigint') throw new Error(`fromLanes: a ${shape} lane is a BigInt, got ${typeof x}`);
      const u = BigInt.asUintN(64, x);
      put(8 * i, Number(u & 0xffffffffn), 4);
      put(8 * i + 4, Number(u >> 32n), 4);
    } else {
      if (typeof x !== 'number') throw new Error(`fromLanes: a ${shape} lane is a number, got ${typeof x}`);
      put(n * i, x, n);
    }
  }
  return Object.freeze(out);
}

/** how a v128 constant prints: as four i32 words in hex, as the text format can write it */
export function formatV128(v: V128): string {
  return 'i32x4 ' + lanes(v, 'i32x4', false).map(w => `0x${w.toString(16).padStart(8, '0')}`).join(' ');
}

// ------------------------------------------------------------------ combinators
type Un = (a: V128) => V128;
type Bin = (a: V128, b: V128) => V128;
type LaneFn1 = (x: any) => any;
type LaneFn2 = (x: any, y: any) => any;
const un = (name: string): LaneFn1 => (UNARY as Record<string, LaneFn1>)[name];
const bin = (name: string): LaneFn2 => (BINARY as Record<string, LaneFn2>)[name];

/** f on every lane (read signed or unsigned), the result in the same shape */
const map =
  (shape: Shape, signed: boolean, f: LaneFn1): Un =>
  a =>
    fromLanes(shape, lanes(a, shape, signed).map(x => f(x)));
/** f on the lanes of two operands, pairwise */
const zip =
  (shape: Shape, signed: boolean, f: LaneFn2): Bin =>
  (a, b) => {
    const x = lanes(a, shape, signed),
      y = lanes(b, shape, signed);
    return fromLanes(shape, x.map((xi, i) => f(xi, y[i])));
  };
const sat = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
const popcnt8 = (x: number): number => {
  let n = 0;
  for (; x; x &= x - 1) n++;
  return n;
};

type IntShape = 'i8x16' | 'i16x8' | 'i32x4' | 'i64x2';
const INT: readonly IntShape[] = ['i8x16', 'i16x8', 'i32x4', 'i64x2'];
const NARROW_INT: readonly ('i8x16' | 'i16x8')[] = ['i8x16', 'i16x8'];
const LIMIT = { i8x16: { smin: -128, smax: 127, umax: 255 }, i16x8: { smin: -32768, smax: 32767, umax: 65535 } };
/** a wide shape and the shape of half its width, whose lanes extend, extadd and extmul widen */
const WIDENS: readonly [wide: 'i16x8' | 'i32x4' | 'i64x2', narrow: 'i8x16' | 'i16x8' | 'i32x4'][] = [
  ['i16x8', 'i8x16'],
  ['i32x4', 'i16x8'],
  ['i64x2', 'i32x4'],
];
const FLOAT: readonly [shape: 'f32x4' | 'f64x2', scalar: 'f32' | 'f64'][] = [
  ['f32x4', 'f32'],
  ['f64x2', 'f64'],
];
const halfOf = <T>(xs: T[], half: 'low' | 'high'): T[] => (half === 'low' ? xs.slice(0, xs.length / 2) : xs.slice(xs.length / 2));

// ------------------------------------------------------------------ v128.unop: one v128 to one v128
export const SIMD_UNARY: Record<string, Un> = {
  'v128.not': a => v128(a.map(x => ~x)),
  'i8x16.popcnt': map('i8x16', false, popcnt8),
  'i64x2.abs': map('i64x2', true, (x: bigint) => (x < 0n ? -x : x)),
  'i64x2.neg': map('i64x2', true, (x: bigint) => -x),
  'f32x4.convert_i32x4_s': a => fromLanes('f32x4', lanes(a, 'i32x4').map(un('f32.convert_i32_s'))),
  'f32x4.convert_i32x4_u': a => fromLanes('f32x4', lanes(a, 'i32x4').map(un('f32.convert_i32_u'))),
  'i32x4.trunc_sat_f32x4_s': a => fromLanes('i32x4', lanes(a, 'f32x4').map(un('i32.trunc_sat_f32_s'))),
  'i32x4.trunc_sat_f32x4_u': a => fromLanes('i32x4', lanes(a, 'f32x4').map(un('i32.trunc_sat_f32_u'))),
  'f64x2.convert_low_i32x4_s': a => fromLanes('f64x2', lanes(a, 'i32x4').slice(0, 2).map(un('f64.convert_i32_s'))),
  'f64x2.convert_low_i32x4_u': a => fromLanes('f64x2', lanes(a, 'i32x4').slice(0, 2).map(un('f64.convert_i32_u'))),
  'i32x4.trunc_sat_f64x2_s_zero': a => fromLanes('i32x4', [...lanes(a, 'f64x2').map(un('i32.trunc_sat_f64_s')), 0, 0]),
  'i32x4.trunc_sat_f64x2_u_zero': a => fromLanes('i32x4', [...lanes(a, 'f64x2').map(un('i32.trunc_sat_f64_u')), 0, 0]),
  'f32x4.demote_f64x2_zero': a => fromLanes('f32x4', [...lanes(a, 'f64x2').map(un('f32.demote_f64')), 0, 0]),
  'f64x2.promote_low_f32x4': a => fromLanes('f64x2', lanes(a, 'f32x4').slice(0, 2).map(un('f64.promote_f32'))),
};
for (const s of ['i8x16', 'i16x8', 'i32x4'] as const) {
  // abs and neg wrap: the most negative lane stays itself
  SIMD_UNARY[`${s}.abs`] = map(s, true, Math.abs);
  SIMD_UNARY[`${s}.neg`] = map(s, true, (x: number) => -x);
}
for (const [s, t] of FLOAT)
  for (const op of ['abs', 'neg', 'sqrt', 'ceil', 'floor', 'trunc', 'nearest']) SIMD_UNARY[`${s}.${op}`] = map(s, true, un(`${t}.${op}`));
for (const [w, n] of WIDENS)
  for (const sg of ['s', 'u'] as const) {
    const signed = sg === 's';
    const widen = (x: Lane): Lane => (w === 'i64x2' ? BigInt(x) : x);
    for (const half of ['low', 'high'] as const)
      SIMD_UNARY[`${w}.extend_${half}_${n}_${sg}`] = a => fromLanes(w, halfOf(lanes(a, n, signed), half).map(widen));
    if (w !== 'i64x2')
      SIMD_UNARY[`${w}.extadd_pairwise_${n}_${sg}`] = a => {
        const x = lanes(a, n, signed) as number[];
        return fromLanes(w, Array.from({ length: LANES[w] }, (_, i) => x[2 * i] + x[2 * i + 1]));
      };
  }

// ------------------------------------------------------------------ v128.binop: two v128s to one v128
export const SIMD_BINARY: Record<string, Bin> = {
  'v128.and': (a, b) => v128(a.map((x, i) => x & b[i])),
  'v128.andnot': (a, b) => v128(a.map((x, i) => x & ~b[i])),
  'v128.or': (a, b) => v128(a.map((x, i) => x | b[i])),
  'v128.xor': (a, b) => v128(a.map((x, i) => x ^ b[i])),
  // lanes of the second operand select bytes of the first; an index out of range selects 0
  'i8x16.swizzle': (a, s) => v128(s.map(i => (i < 16 ? a[i] : 0))),
  // round((x · y) / 2^15), saturated: only -32768 · -32768 overflows
  'i16x8.q15mulr_sat_s': zip('i16x8', true, (x: number, y: number) => sat((x * y + 0x4000) >> 15, -32768, 32767)),
  'i16x8.mul': zip('i16x8', true, Math.imul),
  'i32x4.mul': zip('i32x4', true, Math.imul),
  'i64x2.add': zip('i64x2', true, bin('i64.add')),
  'i64x2.sub': zip('i64x2', true, bin('i64.sub')),
  'i64x2.mul': zip('i64x2', true, bin('i64.mul')),
  // pairwise products of signed i16 lanes, added; only two products of -32768 · -32768 overflow, and wrap
  'i32x4.dot_i16x8_s': (a, b) => {
    const x = lanes(a, 'i16x8') as number[],
      y = lanes(b, 'i16x8') as number[];
    return fromLanes('i32x4', [0, 1, 2, 3].map(i => x[2 * i] * y[2 * i] + x[2 * i + 1] * y[2 * i + 1]));
  },
};
for (const s of ['i8x16', 'i16x8', 'i32x4'] as const) {
  SIMD_BINARY[`${s}.add`] = zip(s, true, (x: number, y: number) => x + y);
  SIMD_BINARY[`${s}.sub`] = zip(s, true, (x: number, y: number) => x - y);
  SIMD_BINARY[`${s}.min_s`] = zip(s, true, Math.min);
  SIMD_BINARY[`${s}.min_u`] = zip(s, false, Math.min);
  SIMD_BINARY[`${s}.max_s`] = zip(s, true, Math.max);
  SIMD_BINARY[`${s}.max_u`] = zip(s, false, Math.max);
}
for (const s of NARROW_INT) {
  const { smin, smax, umax } = LIMIT[s];
  SIMD_BINARY[`${s}.add_sat_s`] = zip(s, true, (x: number, y: number) => sat(x + y, smin, smax));
  SIMD_BINARY[`${s}.add_sat_u`] = zip(s, false, (x: number, y: number) => sat(x + y, 0, umax));
  SIMD_BINARY[`${s}.sub_sat_s`] = zip(s, true, (x: number, y: number) => sat(x - y, smin, smax));
  SIMD_BINARY[`${s}.sub_sat_u`] = zip(s, false, (x: number, y: number) => sat(x - y, 0, umax));
  SIMD_BINARY[`${s}.avgr_u`] = zip(s, false, (x: number, y: number) => (x + y + 1) >>> 1);
  // narrow: the signed lanes of both operands of the wider shape, saturated to this shape's signed or unsigned range
  const wide = s === 'i8x16' ? 'i16x8' : 'i32x4';
  for (const [sg, lo, hi] of [
    ['s', smin, smax],
    ['u', 0, umax],
  ] as const)
    SIMD_BINARY[`${s}.narrow_${wide}_${sg}`] = (a, b) =>
      fromLanes(s, [...lanes(a, wide), ...lanes(b, wide)].map(x => sat(x as number, lo, hi)));
}
for (const [w, n] of WIDENS)
  for (const sg of ['s', 'u'] as const)
    for (const half of ['low', 'high'] as const)
      SIMD_BINARY[`${w}.extmul_${half}_${n}_${sg}`] = (a, b) => {
        const x = halfOf(lanes(a, n, sg === 's'), half),
          y = halfOf(lanes(b, n, sg === 's'), half);
        // i16 · i16 and u16 · u16 are exact as numbers (< 2^32); i32 · i32 needs BigInts
        return fromLanes(w, x.map((xi, i) => (w === 'i64x2' ? BigInt(xi) * BigInt(y[i]) : (xi as number) * (y[i] as number))));
      };
for (const [s, t] of FLOAT) {
  for (const op of ['add', 'sub', 'mul', 'div', 'min', 'max']) SIMD_BINARY[`${s}.${op}`] = zip(s, true, bin(`${t}.${op}`));
  const fv: (bits: any) => number = t === 'f32' ? f32 : f64;
  // pmin(x, y) = y < x ? y : x and pmax(x, y) = x < y ? y : x, on the values; the result is an operand, bit for bit
  SIMD_BINARY[`${s}.pmin`] = zip(s, true, (x, y) => (fv(y) < fv(x) ? y : x));
  SIMD_BINARY[`${s}.pmax`] = zip(s, true, (x, y) => (fv(x) < fv(y) ? y : x));
}

// ------------------------------------------------------------------ v128.compare: lanes of all ones or zeros
type Rel = (x: any, y: any) => boolean;
const REL: Record<string, Rel> = {
  eq: (x, y) => x === y,
  ne: (x, y) => x !== y,
  lt: (x, y) => x < y,
  gt: (x, y) => x > y,
  le: (x, y) => x <= y,
  ge: (x, y) => x >= y,
};
export const SIMD_COMPARE: Record<string, Bin> = {};
for (const s of ['i8x16', 'i16x8', 'i32x4'] as const) {
  SIMD_COMPARE[`${s}.eq`] = zip(s, true, (x, y) => (x === y ? -1 : 0));
  SIMD_COMPARE[`${s}.ne`] = zip(s, true, (x, y) => (x !== y ? -1 : 0));
  for (const r of ['lt', 'gt', 'le', 'ge'])
    for (const sg of ['s', 'u'] as const) SIMD_COMPARE[`${s}.${r}_${sg}`] = zip(s, sg === 's', (x, y) => (REL[r](x, y) ? -1 : 0));
}
SIMD_COMPARE['i64x2.eq'] = zip('i64x2', true, (x, y) => (x === y ? -1n : 0n));
SIMD_COMPARE['i64x2.ne'] = zip('i64x2', true, (x, y) => (x !== y ? -1n : 0n));
for (const r of ['lt', 'gt', 'le', 'ge']) SIMD_COMPARE[`i64x2.${r}_s`] = zip('i64x2', true, (x, y) => (REL[r](x, y) ? -1n : 0n));
for (const [s, t] of FLOAT)
  for (const r of ['eq', 'ne', 'lt', 'gt', 'le', 'ge']) {
    const f = bin(`${t}.${r}`);
    // the scalar comparison (false for NaN, except ne), as a lane of all ones or zeros of the same width
    SIMD_COMPARE[`${s}.${r}`] = zip(s, true, t === 'f32' ? (x, y) => (f(x, y) ? 0xffffffff : 0) : (x, y) => (f(x, y) ? -1n : 0n));
  }

// ------------------------------------------------------------------ v128.shift: a v128 and an i32 count
/** shifts: the count is taken modulo the lane width */
export const SIMD_SHIFT: Record<string, (a: V128, n: number) => V128> = {};
for (const s of INT) {
  if (s === 'i64x2') {
    for (const op of ['shl', 'shr_s', 'shr_u']) {
      const f = bin(`i64.${op}`); // masks the count with 63
      SIMD_SHIFT[`i64x2.${op}`] = (a, n) => map('i64x2', true, x => f(x, BigInt(n)))(a);
    }
    continue;
  }
  const bits = laneBytes(s) * 8;
  SIMD_SHIFT[`${s}.shl`] = (a, n) => map(s, true, (x: number) => x << (n & (bits - 1)))(a);
  SIMD_SHIFT[`${s}.shr_s`] = (a, n) => map(s, true, (x: number) => x >> (n & (bits - 1)))(a);
  SIMD_SHIFT[`${s}.shr_u`] = (a, n) => map(s, false, (x: number) => x >>> (n & (bits - 1)))(a);
}

// ------------------------------------------------------------------ v128.test: a v128 to an i32
export const SIMD_TEST: Record<string, (a: V128) => number> = {
  'v128.any_true': a => (a.some(x => x !== 0) ? 1 : 0),
};
for (const s of INT) {
  SIMD_TEST[`${s}.all_true`] = a => (lanes(a, s).every(x => x !== 0 && x !== 0n) ? 1 : 0);
  // bit i is the sign bit of lane i
  SIMD_TEST[`${s}.bitmask`] = a => lanes(a, s).reduce<number>((m, x, i) => ((typeof x === 'bigint' ? x < 0n : x < 0) ? m | (1 << i) : m), 0);
}

// ------------------------------------------------------------------ lanes, shuffles, bitselect
/** a v128 with every lane x (an i32 for i8 and i16 lanes, truncated) */
export const splat = (shape: Shape, x: Lane): V128 => fromLanes(shape, new Array(LANES[shape]).fill(x));
/** lane i as a scalar: i8 and i16 lanes sign- or zero-extended to an i32 */
export const extractLane = (v: V128, shape: Shape, i: number, signed = true): Lane =>
  shape === 'i32x4' || shape === 'i64x2' ? lane(v, shape, i, true) : lane(v, shape, i, signed);
export function replaceLane(v: V128, shape: Shape, i: number, x: Lane): V128 {
  const xs = lanes(v, shape);
  xs[i] = x;
  return fromLanes(shape, xs);
}
/** byte i of the result is byte idx[i] of the 32 bytes a, b (every idx[i] < 32, as validation checked) */
export const shuffle = (a: V128, b: V128, idx: readonly number[]): V128 => v128(idx.map(i => (i < 16 ? a[i] : b[i - 16])));
/** the bits of a where c has ones, of b where it has zeros */
export const bitselect = (a: V128, b: V128, c: V128): V128 => v128(a.map((x, i) => (x & c[i]) | (b[i] & ~c[i])));

// ------------------------------------------------------------------ memory (the address is checked by the caller)
export const load = (u8: Uint8Array, a: number): V128 => v128(u8.subarray(a, a + 16));
/** 8 bytes, as half-width lanes, each extended to a lane of `shape` */
export function loadExtend(u8: Uint8Array, a: number, shape: 'i16x8' | 'i32x4' | 'i64x2', signed: boolean): V128 {
  const narrow = WIDENS.find(([w]) => w === shape)![1];
  const half = v128([...u8.subarray(a, a + 8), 0, 0, 0, 0, 0, 0, 0, 0]);
  return SIMD_UNARY[`${shape}.extend_low_${narrow}_${signed ? 's' : 'u'}`](half);
}
export function loadSplat(u8: Uint8Array, a: number, shape: Shape): V128 {
  const n = laneBytes(shape);
  return v128(Array.from({ length: 16 }, (_, i) => u8[a + (i % n)]));
}
export function loadZero(u8: Uint8Array, a: number, shape: Shape): V128 {
  const n = laneBytes(shape);
  return v128(Array.from({ length: 16 }, (_, i) => (i < n ? u8[a + i] : 0)));
}
export function loadLane(u8: Uint8Array, a: number, v: V128, shape: Shape, i: number): V128 {
  const n = laneBytes(shape);
  const out = v.slice();
  for (let k = 0; k < n; k++) out[i * n + k] = u8[a + k];
  return v128(out);
}
export const store = (u8: Uint8Array, a: number, v: V128): void => u8.set(v, a);
export function storeLane(u8: Uint8Array, a: number, v: V128, shape: Shape, i: number): void {
  const n = laneBytes(shape);
  for (let k = 0; k < n; k++) u8[a + k] = v[i * n + k];
}
