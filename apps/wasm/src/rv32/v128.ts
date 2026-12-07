// v128.ts — the v128 pass (CTK-009 S3): every v128 value becomes four i32 words (word k = bytes 4k … 4k+3 of the
// value, little-endian), and every SIMD op a sequence of scalar ops on the words or on the lanes. It is the first
// stage of RV32 legalization, before the i64 pass, and runs only on a module that has a v128 somewhere (so a module
// without SIMD goes through exactly the pipeline it went through before S3).
//
// The lanes come out of the words as the scalar type the existing passes legalize:
//   i8, i16 lanes   i32 values, sign- or zero-extended (shifts and masks of their word)
//   i32 lanes       the words themselves
//   f32 lanes       f32 values (f32.reinterpret_i32 of the word; back with i32.reinterpret_f32): the f32 pass and the F
//                   extension do the arithmetic, so their NaNs are the scalar ops'
//   i64 lanes       i64 values (i64.join of two words; back with i64.split): the i64 pass splits them again, for free
//   f64 lanes       f64 values (f64.join; back with f64.split): the f64 pass turns them into pairs and libgcc calls
// So a lane-wise op is the scalar op on each lane: `f64x2.nearest` is two `f64.nearest`, which the f64 pass makes
// `nearbyint` calls, exactly as for scalar code. Where whole words compute the lanes exactly, the pass uses them: the
// bitwise ops, i32x4 arithmetic, i8x16/i16x8 add and sub (SWAR: the lanes' high bits added apart, so no carry crosses
// a lane), i8x16.popcnt, f32/f64 abs and neg (sign bits; NaN payloads stay), i64x2 extmul (mul and mulh).
//
// Memory: a v128 access becomes word (or narrower) accesses at offset, offset + 4, … of the same address value. The
// bounds check stays the one `mem.check` of the whole width that the bounds pass (mid's legalize.ts, run before
// legalization) put before the SIMD access, so a v128.store that runs past the end traps before it writes anything.
// The selector then sees accesses that this check covers.

import type { AnyBuilder, AnyValue } from '@go-go-golems/compiler-toolkit';
import { LANES } from '@go-go-golems/ctk-mid';
import type { Shape } from '@go-go-golems/ctk-mid';
import { v128Words } from './boundary.ts';
import { splitPass } from './split.ts';
import type { Case, Cx } from './split.ts';

type V = AnyValue;
type B = AnyBuilder;
/** a v128's four words */
type W = V[];

const I = (b: B, op: string, ...a: V[]): V => b[`i32.${op}`](...a);

/**
 * The constants of one lowering, made once each: a mask used for every word is one i32.const (one `li`, or `lui` +
 * `addi`), not four.
 */
function consts(b: B): (n: number) => V {
  const made = new Map<number, V>();
  return n => {
    n |= 0;
    const c = made.get(n);
    if (c) return c;
    const d: V = b['i32.const'](n);
    made.set(n, d);
    return d;
  };
}
type K = (n: number) => V;

/** whether x is known to lie in [0, 2^bits): an and with a small mask, a logical shift right far enough, a narrow
 * unsigned load, a small constant (so packing it needs no mask) */
function fits(x: V, bits: number): boolean {
  const top = 2 ** bits;
  const kOf = (y: V): number | null => (y.kind === 'i32.const' ? y.attrs.value >>> 0 : null);
  switch (x.kind) {
    case 'i32.const':
      return x.attrs.value >>> 0 < top;
    case 'i32.and': {
      const m = kOf(x.arg(1)) ?? kOf(x.arg(0));
      return m !== null && m < top;
    }
    case 'i32.shr_u': {
      const s = kOf(x.arg(1));
      return s !== null && (s & 31) >= 32 - bits;
    }
    case 'i32.load8_u':
      return bits >= 8;
    case 'i32.load16_u':
      return bits >= 16;
    case 'i32.eqz':
    case 'i32.eq':
    case 'i32.ne':
    case 'i32.lt_s':
    case 'i32.lt_u':
      return true;
  }
  return false;
}

// ------------------------------------------------------------------ lanes in and out of words
const shl = (b: B, K: K, x: V, n: number): V => (n === 0 ? x : I(b, 'shl', x, K(n)));
const shrU = (b: B, K: K, x: V, n: number): V => (n === 0 ? x : I(b, 'shr_u', x, K(n)));
const shrS = (b: B, K: K, x: V, n: number): V => (n === 0 ? x : I(b, 'shr_s', x, K(n)));
const and = (b: B, K: K, x: V, m: number): V => I(b, 'and', x, K(m));
const orAll = (b: B, xs: V[]): V => xs.reduce((acc, x) => I(b, 'or', acc, x));
const andAll = (b: B, xs: V[]): V => xs.reduce((acc, x) => I(b, 'and', acc, x));
const proj2 = (b: B, t: V): V[] => [b.proj(t, { index: 0, ty: 'i32' }), b.proj(t, { index: 1, ty: 'i32' })];

/** lane i of the words w: i8/i16 lanes as i32 values extended as `signed` says; i64/f32/f64 lanes as those types */
function lane(b: B, K: K, w: W, shape: Shape, i: number, signed: boolean): V {
  switch (shape) {
    case 'i8x16': {
      const x = w[i >> 2],
        j = i & 3;
      if (signed) return j === 3 ? shrS(b, K, x, 24) : j === 0 ? I(b, 'extend8_s', x) : shrS(b, K, shl(b, K, x, 24 - 8 * j), 24);
      return j === 3 ? shrU(b, K, x, 24) : and(b, K, shrU(b, K, x, 8 * j), 0xff);
    }
    case 'i16x8': {
      const x = w[i >> 1];
      if (i & 1) return signed ? shrS(b, K, x, 16) : shrU(b, K, x, 16);
      return signed ? I(b, 'extend16_s', x) : and(b, K, x, 0xffff);
    }
    case 'i32x4':
      return w[i];
    case 'f32x4':
      return b['f32.reinterpret_i32'](w[i]);
    case 'i64x2':
      return b['i64.join'](w[2 * i], w[2 * i + 1]);
    case 'f64x2':
      return b['f64.join'](w[2 * i], w[2 * i + 1]);
  }
}
/** lanes from … from + count - 1 of w */
const lanes = (b: B, K: K, w: W, shape: Shape, signed: boolean, from = 0, count = LANES[shape]): V[] =>
  Array.from({ length: count }, (_, i) => lane(b, K, w, shape, from + i, signed));

/** an i8 or i16 lane value at bit position `at` of its word: masked to the lane's width (unless it is known to fit, or
 * it goes to the top of the word, where the shift drops the rest) */
const place = (b: B, K: K, x: V, bits: number, at: number): V =>
  shl(b, K, at + bits === 32 || fits(x, bits) ? x : and(b, K, x, bits === 8 ? 0xff : 0xffff), at);

/** the words of a shape's lanes (each lane value truncated to the lane's width) */
function pack(b: B, K: K, shape: Shape, xs: V[]): W {
  switch (shape) {
    case 'i8x16':
      return [0, 1, 2, 3].map(k => orAll(b, [0, 1, 2, 3].map(j => place(b, K, xs[4 * k + j], 8, 8 * j))));
    case 'i16x8':
      return [0, 1, 2, 3].map(k => I(b, 'or', place(b, K, xs[2 * k], 16, 0), place(b, K, xs[2 * k + 1], 16, 16)));
    case 'i32x4':
      return xs;
    case 'f32x4':
      return xs.map(x => b['i32.reinterpret_f32'](x));
    case 'i64x2':
      return xs.flatMap(x => proj2(b, b['i64.split'](x)));
    case 'f64x2':
      return xs.flatMap(x => proj2(b, b['f64.split'](x)));
  }
}

/** w with lane i replaced by x (an i32 for i8/i16/i32 lanes, else the lane's type) */
function insert(b: B, K: K, w: W, shape: Shape, i: number, x: V): W {
  const out = [...w];
  switch (shape) {
    case 'i8x16': {
      const j = i & 3;
      out[i >> 2] = I(b, 'or', and(b, K, w[i >> 2], ~(0xff << (8 * j))), place(b, K, x, 8, 8 * j));
      break;
    }
    case 'i16x8': {
      const j = i & 1;
      out[i >> 1] = I(b, 'or', and(b, K, w[i >> 1], j ? 0xffff : 0xffff0000), place(b, K, x, 16, 16 * j));
      break;
    }
    case 'i32x4':
      out[i] = x;
      break;
    case 'f32x4':
      out[i] = b['i32.reinterpret_f32'](x);
      break;
    case 'i64x2':
    case 'f64x2':
      [out[2 * i], out[2 * i + 1]] = proj2(b, b[shape === 'i64x2' ? 'i64.split' : 'f64.split'](x));
      break;
  }
  return out;
}

// ------------------------------------------------------------------ the lane-wise families
type Un = (b: B, K: K, a: W) => W;
type Bin = (b: B, K: K, a: W, c: W) => W;
type Sh = (b: B, K: K, a: W, n: V, k: number | null) => W;
type Test = (b: B, K: K, a: W) => V;
type F1 = (b: B, K: K, x: V) => V;
type F2 = (b: B, K: K, x: V, y: V) => V;

/** f on every lane (read signed or not), the results packed as `out` */
const map =
  (shape: Shape, signed: boolean, f: F1, out: Shape = shape): Un =>
  (b, K, a) =>
    pack(b, K, out, lanes(b, K, a, shape, signed).map(x => f(b, K, x)));
/** f on the lanes of two operands, pairwise */
const zip =
  (shape: Shape, signed: boolean, f: F2, out: Shape = shape): Bin =>
  (b, K, a, c) => {
    const xs = lanes(b, K, a, shape, signed),
      ys = lanes(b, K, c, shape, signed);
    return pack(b, K, out, xs.map((x, i) => f(b, K, x, ys[i])));
  };
/** f on the words, pairwise */
const words =
  (f: F2): Bin =>
  (b, K, a, c) =>
    a.map((x, i) => f(b, K, x, c[i]));
const op2 =
  (name: string): F2 =>
  (b, _K, x, y) =>
    b[name](x, y);
const op1 =
  (name: string): F1 =>
  (b, _K, x) =>
    b[name](x);

const H8 = 0x80808080 | 0,
  L8 = 0x7f7f7f7f,
  H16 = 0x80008000 | 0,
  L16 = 0x7fff7fff;
/** lane-wise add of the bytes (h = H8) or halves (h = H16) of two words: the lanes' high bits are added apart (xor),
 * so no carry crosses a lane */
const swarAdd =
  (h: number, l: number): F2 =>
  (b, K, x, y) =>
    I(b, 'xor', I(b, 'add', I(b, 'and', x, K(l)), I(b, 'and', y, K(l))), I(b, 'and', I(b, 'xor', x, y), K(h)));
/** lane-wise subtract: each lane of x with its high bit set (so it never borrows from the next lane) minus the lane of
 * y without it; the high bit is then x's xor y's xor the borrow, which the xor with ~(x ^ y) restores */
const swarSub =
  (h: number, l: number): F2 =>
  (b, K, x, y) =>
    I(b, 'xor', I(b, 'sub', I(b, 'or', x, K(h)), I(b, 'and', y, K(l))), I(b, 'xor', I(b, 'and', I(b, 'xor', x, y), K(h)), K(h)));

/** x clamped to [lo, hi] (signed compares) */
const clamp = (b: B, K: K, x: V, lo: number, hi: number): V =>
  b.select(K(hi), b.select(K(lo), x, I(b, 'lt_s', x, K(lo))), I(b, 'gt_s', x, K(hi)));
const minmax =
  (cmp: string): F2 =>
  (b, _K, x, y) =>
    b.select(x, y, b[cmp](x, y));
/** all ones (-1) where the scalar comparison c (0 or 1) holds */
const mask = (b: B, K: K, c: V): V => I(b, 'sub', K(0), c);

type IntShape = 'i8x16' | 'i16x8' | 'i32x4';
const LIMIT = { i8x16: { smin: -128, smax: 127, umax: 255 }, i16x8: { smin: -32768, smax: 32767, umax: 65535 } };
/** the shape of half the lane width, whose lanes extend, extadd and extmul widen */
const NARROWER: Record<string, Shape> = { i16x8: 'i8x16', i32x4: 'i16x8', i64x2: 'i32x4' };

const UNOP: Record<string, Un> = {
  'v128.not': (b, K, a) => a.map(x => I(b, 'xor', x, K(-1))),
  // the byte-wise population count of every byte at once: pairs, then nibbles, then bytes
  'i8x16.popcnt': (b, K, a) =>
    a.map(w => {
      const x = I(b, 'sub', w, I(b, 'and', I(b, 'shr_u', w, K(1)), K(0x55555555)));
      const y = I(b, 'add', I(b, 'and', x, K(0x33333333)), I(b, 'and', I(b, 'shr_u', x, K(2)), K(0x33333333)));
      return I(b, 'and', I(b, 'add', y, I(b, 'shr_u', y, K(4))), K(0x0f0f0f0f));
    }),
  'i8x16.neg': (b, K, a) => a.map(x => swarSub(H8, L8)(b, K, K(0), x)),
  'i16x8.neg': (b, K, a) => a.map(x => swarSub(H16, L16)(b, K, K(0), x)),
  'i32x4.neg': (b, K, a) => a.map(x => I(b, 'sub', K(0), x)),
  'i64x2.neg': map('i64x2', true, (b, _K, x) => b['i64.sub'](b['i64.const']({ value: 0n }), x)),
  'i64x2.abs': map('i64x2', true, (b, _K, x) => {
    const zero = b['i64.const']({ value: 0n });
    return b.select(b['i64.sub'](zero, x), x, b['i64.lt_s'](x, zero));
  }),
  // f32/f64 abs and neg are sign-bit operations on the words: NaN payloads stay, bit for bit
  'f32x4.abs': (b, K, a) => a.map(x => I(b, 'and', x, K(0x7fffffff))),
  'f32x4.neg': (b, K, a) => a.map(x => I(b, 'xor', x, K(0x80000000))),
  'f64x2.abs': (b, K, a) => a.map((x, i) => (i & 1 ? I(b, 'and', x, K(0x7fffffff)) : x)),
  'f64x2.neg': (b, K, a) => a.map((x, i) => (i & 1 ? I(b, 'xor', x, K(0x80000000)) : x)),
  'f32x4.convert_i32x4_s': map('i32x4', true, op1('f32.convert_i32_s'), 'f32x4'),
  'f32x4.convert_i32x4_u': map('i32x4', true, op1('f32.convert_i32_u'), 'f32x4'),
  'i32x4.trunc_sat_f32x4_s': map('f32x4', true, op1('i32.trunc_sat_f32_s'), 'i32x4'),
  'i32x4.trunc_sat_f32x4_u': map('f32x4', true, op1('i32.trunc_sat_f32_u'), 'i32x4'),
  'f64x2.convert_low_i32x4_s': (b, K, a) => pack(b, K, 'f64x2', [a[0], a[1]].map(x => b['f64.convert_i32_s'](x))),
  'f64x2.convert_low_i32x4_u': (b, K, a) => pack(b, K, 'f64x2', [a[0], a[1]].map(x => b['f64.convert_i32_u'](x))),
  'i32x4.trunc_sat_f64x2_s_zero': (b, K, a) => [...lanes(b, K, a, 'f64x2', true).map(x => b['i32.trunc_sat_f64_s'](x)), K(0), K(0)],
  'i32x4.trunc_sat_f64x2_u_zero': (b, K, a) => [...lanes(b, K, a, 'f64x2', true).map(x => b['i32.trunc_sat_f64_u'](x)), K(0), K(0)],
  'f32x4.demote_f64x2_zero': (b, K, a) => [...pack(b, K, 'f32x4', lanes(b, K, a, 'f64x2', true).map(x => b['f32.demote_f64'](x))), K(0), K(0)],
  'f64x2.promote_low_f32x4': (b, K, a) => pack(b, K, 'f64x2', lanes(b, K, a, 'f32x4', true, 0, 2).map(x => b['f64.promote_f32'](x))),
};
for (const s of ['i8x16', 'i16x8', 'i32x4'] as const)
  UNOP[`${s}.abs`] = map(s, true, (b, K, x) => b.select(I(b, 'sub', K(0), x), x, I(b, 'lt_s', x, K(0))));
for (const [s, t] of [
  ['f32x4', 'f32'],
  ['f64x2', 'f64'],
] as const)
  for (const o of ['sqrt', 'ceil', 'floor', 'trunc', 'nearest']) UNOP[`${s}.${o}`] = map(s, true, op1(`${t}.${o}`));
for (const [w, n] of Object.entries(NARROWER) as [Shape, Shape][])
  for (const sg of ['s', 'u'] as const) {
    const signed = sg === 's';
    for (const half of ['low', 'high'] as const) {
      const from = half === 'low' ? 0 : LANES[w];
      UNOP[`${w}.extend_${half}_${n}_${sg}`] =
        w === 'i64x2'
          ? (b, K, a) => lanes(b, K, a, n, signed, from, 2).flatMap(x => [x, signed ? I(b, 'shr_s', x, K(31)) : K(0)])
          : (b, K, a) => pack(b, K, w, lanes(b, K, a, n, signed, from, LANES[w]));
    }
    if (w !== 'i64x2')
      UNOP[`${w}.extadd_pairwise_${n}_${sg}`] = (b, K, a) => {
        const x = lanes(b, K, a, n, signed);
        return pack(b, K, w, Array.from({ length: LANES[w] }, (_, i) => I(b, 'add', x[2 * i], x[2 * i + 1])));
      };
  }

const BINOP: Record<string, Bin> = {
  'v128.and': words(op2('i32.and')),
  'v128.or': words(op2('i32.or')),
  'v128.xor': words(op2('i32.xor')),
  'v128.andnot': words((b, K, x, y) => I(b, 'and', x, I(b, 'xor', y, K(-1)))),
  'i8x16.add': words(swarAdd(H8, L8)),
  'i8x16.sub': words(swarSub(H8, L8)),
  'i16x8.add': words(swarAdd(H16, L16)),
  'i16x8.sub': words(swarSub(H16, L16)),
  'i32x4.add': words(op2('i32.add')),
  'i32x4.sub': words(op2('i32.sub')),
  'i32x4.mul': words(op2('i32.mul')),
  'i16x8.mul': zip('i16x8', true, op2('i32.mul')),
  'i64x2.add': zip('i64x2', true, op2('i64.add')),
  'i64x2.sub': zip('i64x2', true, op2('i64.sub')),
  'i64x2.mul': zip('i64x2', true, op2('i64.mul')),
  // round((x · y) / 2^15): the product of two i16 lanes fits an i32; only -32768 · -32768 overflows the result
  'i16x8.q15mulr_sat_s': zip('i16x8', true, (b, K, x, y) => {
    const r = I(b, 'shr_s', I(b, 'add', I(b, 'mul', x, y), K(0x4000)), K(15));
    return b.select(K(0x7fff), r, I(b, 'gt_s', r, K(0x7fff)));
  }),
  // pairwise products of the signed i16 lanes, added; i32 arithmetic wraps the one overflow as Wasm does
  'i32x4.dot_i16x8_s': (b, K, a, c) =>
    [0, 1, 2, 3].map(i => {
      const [x0, x1] = lanes(b, K, a, 'i16x8', true, 2 * i, 2),
        [y0, y1] = lanes(b, K, c, 'i16x8', true, 2 * i, 2);
      return I(b, 'add', I(b, 'mul', x0, y0), I(b, 'mul', x1, y1));
    }),
  // byte i of the result is byte s[i] of a, or 0 when s[i] >= 16: the word by bits 2-3 of the index, the byte in it
  // by bits 0-1
  'i8x16.swizzle': (b, K, a, s) => {
    const out: V[] = [];
    for (let i = 0; i < 16; i++) {
      const idx = lane(b, K, s, 'i8x16', i, false);
      const bit2 = I(b, 'and', idx, K(4)),
        bit3 = I(b, 'and', idx, K(8));
      const w = b.select(b.select(a[3], a[2], bit2), b.select(a[1], a[0], bit2), bit3);
      const byte = I(b, 'and', I(b, 'shr_u', w, I(b, 'and', I(b, 'shl', idx, K(3)), K(24))), K(0xff));
      out.push(b.select(byte, K(0), I(b, 'lt_u', idx, K(16))));
    }
    return pack(b, K, 'i8x16', out);
  },
};
for (const s of ['i8x16', 'i16x8', 'i32x4'] as const) {
  BINOP[`${s}.min_s`] = zip(s, true, minmax('i32.lt_s'));
  BINOP[`${s}.min_u`] = zip(s, false, minmax('i32.lt_u'));
  BINOP[`${s}.max_s`] = zip(s, true, minmax('i32.gt_s'));
  BINOP[`${s}.max_u`] = zip(s, false, minmax('i32.gt_u'));
}
for (const s of ['i8x16', 'i16x8'] as const) {
  const { smin, smax, umax } = LIMIT[s];
  BINOP[`${s}.add_sat_s`] = zip(s, true, (b, K, x, y) => clamp(b, K, I(b, 'add', x, y), smin, smax));
  BINOP[`${s}.add_sat_u`] = zip(s, false, (b, K, x, y) => {
    const r = I(b, 'add', x, y);
    return b.select(K(umax), r, I(b, 'gt_s', r, K(umax)));
  });
  BINOP[`${s}.sub_sat_s`] = zip(s, true, (b, K, x, y) => clamp(b, K, I(b, 'sub', x, y), smin, smax));
  BINOP[`${s}.sub_sat_u`] = zip(s, false, (b, K, x, y) => {
    const r = I(b, 'sub', x, y);
    return b.select(K(0), r, I(b, 'lt_s', r, K(0)));
  });
  BINOP[`${s}.avgr_u`] = zip(s, false, (b, K, x, y) => I(b, 'shr_u', I(b, 'add', I(b, 'add', x, y), K(1)), K(1)));
  // narrow: the signed lanes of both operands of the wider shape, saturated to this shape's signed or unsigned range
  const wide: Shape = s === 'i8x16' ? 'i16x8' : 'i32x4';
  for (const [sg, lo, hi] of [
    ['s', smin, smax],
    ['u', 0, umax],
  ] as const)
    BINOP[`${s}.narrow_${wide}_${sg}`] = (b, K, a, c) =>
      pack(b, K, s, [...lanes(b, K, a, wide, true), ...lanes(b, K, c, wide, true)].map(x => clamp(b, K, x, lo, hi)));
}
for (const [w, n] of Object.entries(NARROWER) as [Shape, Shape][])
  for (const sg of ['s', 'u'] as const)
    for (const half of ['low', 'high'] as const) {
      const signed = sg === 's',
        from = half === 'low' ? 0 : LANES[w];
      BINOP[`${w}.extmul_${half}_${n}_${sg}`] = (b, K, a, c) => {
        const xs = lanes(b, K, a, n, signed, from, LANES[w]),
          ys = lanes(b, K, c, n, signed, from, LANES[w]);
        // i32 · i32 to i64: the low word and the high word (mulh, mulhu) of the product
        if (w === 'i64x2') return xs.flatMap((x, i) => [I(b, 'mul', x, ys[i]), b[signed ? 'rv.mulh' : 'rv.mulhu'](x, ys[i])]);
        return pack(b, K, w, xs.map((x, i) => I(b, 'mul', x, ys[i])));
      };
    }
for (const [s, t] of [
  ['f32x4', 'f32'],
  ['f64x2', 'f64'],
] as const) {
  for (const o of ['add', 'sub', 'mul', 'div', 'min', 'max']) BINOP[`${s}.${o}`] = zip(s, true, op2(`${t}.${o}`));
  // pmin(x, y) = y < x ? y : x, pmax(x, y) = x < y ? y : x: the operand's words are selected, so its bits (a NaN's
  // payload too) are the result's
  for (const [o, swap] of [
    ['pmin', true],
    ['pmax', false],
  ] as const)
    BINOP[`${s}.${o}`] = (b, K, a, c) => {
      const xs = lanes(b, K, a, s, true),
        ys = lanes(b, K, c, s, true);
      const conds = xs.map((x, i) => (swap ? b[`${t}.lt`](ys[i], x) : b[`${t}.lt`](x, ys[i])));
      const per = 4 / xs.length;
      return a.map((x, k) => b.select(c[k], x, conds[Math.floor(k / per)]));
    };
}

const COMPARE: Record<string, Bin> = {};
for (const s of ['i8x16', 'i16x8', 'i32x4'] as IntShape[])
  for (const r of ['eq', 'ne', 'lt_s', 'lt_u', 'gt_s', 'gt_u', 'le_s', 'le_u', 'ge_s', 'ge_u']) {
    if ((r === 'eq' || r === 'ne') && s === 'i32x4') COMPARE[`${s}.${r}`] = words((b, K, x, y) => mask(b, K, I(b, r, x, y)));
    else if (r === 'eq' || r === 'ne') COMPARE[`${s}.${r}`] = zip(s, false, (b, K, x, y) => mask(b, K, I(b, r, x, y)));
    else COMPARE[`${s}.${r}`] = zip(s, r.endsWith('_s'), (b, K, x, y) => mask(b, K, I(b, r, x, y)));
  }
for (const r of ['eq', 'ne', 'lt_s', 'gt_s', 'le_s', 'ge_s'])
  COMPARE[`i64x2.${r}`] = (b, K, a, c) => {
    const xs = lanes(b, K, a, 'i64x2', true),
      ys = lanes(b, K, c, 'i64x2', true);
    return xs.flatMap((x, i) => {
      const m = mask(b, K, b[`i64.${r}`](x, ys[i]));
      return [m, m];
    });
  };
for (const r of ['eq', 'ne', 'lt', 'gt', 'le', 'ge']) {
  COMPARE[`f32x4.${r}`] = zip('f32x4', true, (b, K, x, y) => mask(b, K, b[`f32.${r}`](x, y)), 'i32x4');
  COMPARE[`f64x2.${r}`] = (b, K, a, c) => {
    const xs = lanes(b, K, a, 'f64x2', true),
      ys = lanes(b, K, c, 'f64x2', true);
    return xs.flatMap((x, i) => {
      const m = mask(b, K, b[`f64.${r}`](x, ys[i]));
      return [m, m];
    });
  };
}

// shifts: the count modulo the lane width; k is the count when it is a constant (then immediates), else null
const SHIFT: Record<string, Sh> = {};
for (const o of ['shl', 'shr_s', 'shr_u']) {
  // i32 shifts take the count modulo 32 already (Wasm's i32.shl as RISC-V's sll)
  SHIFT[`i32x4.${o}`] = (b, K, a, n, k) => a.map(x => I(b, o, x, k === null ? n : K(k & 31)));
  SHIFT[`i64x2.${o}`] = (b, K, a, n, k) => {
    const count = k === null ? b['i64.extend_i32_u'](n) : b['i64.const']({ value: BigInt(k & 63) });
    return pack(b, K, 'i64x2', lanes(b, K, a, 'i64x2', true).map(x => b[`i64.${o}`](x, count)));
  };
  for (const [s, bits] of [
    ['i8x16', 8],
    ['i16x8', 16],
  ] as const)
    SHIFT[`${s}.${o}`] = (b, K, a, n, k) => {
      const count = k === null ? I(b, 'and', n, K(bits - 1)) : K(k & (bits - 1));
      return pack(b, K, s, lanes(b, K, a, s, o === 'shr_s').map(x => I(b, o, x, count)));
    };
}

const TEST: Record<string, Test> = {
  'v128.any_true': (b, K, a) => I(b, 'ne', orAll(b, a), K(0)),
  'i8x16.all_true': (b, K, a) => andAll(b, a.flatMap(w => [0, 1, 2, 3].map(j => I(b, 'ne', I(b, 'and', w, K(0xff << (8 * j))), K(0))))),
  'i16x8.all_true': (b, K, a) => andAll(b, a.flatMap(w => [0xffff, 0xffff0000].map(m => I(b, 'ne', I(b, 'and', w, K(m)), K(0))))),
  'i32x4.all_true': (b, K, a) => andAll(b, a.map(w => I(b, 'ne', w, K(0)))),
  'i64x2.all_true': (b, K, a) => I(b, 'and', I(b, 'ne', I(b, 'or', a[0], a[1]), K(0)), I(b, 'ne', I(b, 'or', a[2], a[3]), K(0))),
  // bit i is the sign bit of lane i
  'i8x16.bitmask': (b, K, a) =>
    orAll(
      b,
      a.flatMap((w, k) => [0, 1, 2, 3].map(j => shl(b, K, j === 3 ? shrU(b, K, w, 31) : and(b, K, shrU(b, K, w, 8 * j + 7), 1), 4 * k + j))),
    ),
  'i16x8.bitmask': (b, K, a) => orAll(b, a.flatMap((w, k) => [shl(b, K, and(b, K, shrU(b, K, w, 15), 1), 2 * k), shl(b, K, shrU(b, K, w, 31), 2 * k + 1)])),
  'i32x4.bitmask': (b, K, a) => orAll(b, a.map((w, k) => shl(b, K, shrU(b, K, w, 31), k))),
  'i64x2.bitmask': (b, K, a) => I(b, 'or', shrU(b, K, a[1], 31), shl(b, K, shrU(b, K, a[3], 31), 1)),
};

/** the lowering of a family member, by its Wasm name */
function rule<T>(table: Record<string, T>, v: V): T {
  const name = `${v.attrs.shape}.${v.attrs.operation}`;
  const r = table[name];
  if (!r) throw new Error(`rv32-v128: no lowering of ${name}`);
  return r;
}

// ------------------------------------------------------------------ memory
const NATURAL: Record<string, number> = { 'i32.load': 2, 'i32.store': 2, 'i32.load16_s': 1, 'i32.load16_u': 1, 'i32.store16': 1 };
/** a scalar access of the SIMD access v, `at` bytes past its offset; `align` no larger than the scalar's natural one */
const attrsAt = (v: V, op: string, at: number) => ({ offset: v.attrs.offset + at, align: Math.min(v.attrs.align, NATURAL[op] ?? 0) });
const load = (b: B, v: V, p: V, op: string, at: number): V => b[op](p, attrsAt(v, op, at));
const store = (b: B, v: V, p: V, op: string, at: number, x: V): void => void b[op](p, x, attrsAt(v, op, at));
/** the two words of an 8-byte access at `at` */
const load64 = (b: B, v: V, p: V, at: number): V[] => [load(b, v, p, 'i32.load', at), load(b, v, p, 'i32.load', at + 4)];

const LANE_LOAD: Record<string, string> = { i8x16: 'i32.load8_u', i16x8: 'i32.load16_u', i32x4: 'i32.load' };

const shapeOf = (v: V): Shape => v.attrs.shape as Shape;
const withK =
  (f: (v: V, b: B, cx: Cx, K: K) => V[]): Case =>
  (v, b, cx) =>
    f(v, b, cx, consts(b));

export const V128_CASES: Record<string, Case> = {
  'v128.const': withK((v, b, _cx, K) => v128Words(v.attrs.value).map(K)),
  'v128.load': (v, b, cx) => {
    const p = cx.one(v.arg(0));
    return [0, 4, 8, 12].map(at => load(b, v, p, 'i32.load', at));
  },
  'v128.store': (v, b, cx) => {
    const p = cx.one(v.arg(0));
    cx.quad(v.arg(1)).forEach((w, k) => store(b, v, p, 'i32.store', 4 * k, w));
    return [];
  },
  // 8 bytes of narrow lanes, each extended
  'v128.load_extend': withK((v, b, cx, K) => {
    const p = cx.one(v.arg(0));
    const signed: boolean = v.attrs.signed;
    switch (shapeOf(v)) {
      case 'i16x8': {
        const xs = Array.from({ length: 8 }, (_, j) => load(b, v, p, signed ? 'i32.load8_s' : 'i32.load8_u', j));
        return pack(b, K, 'i16x8', xs);
      }
      case 'i32x4':
        return Array.from({ length: 4 }, (_, j) => load(b, v, p, signed ? 'i32.load16_s' : 'i32.load16_u', 2 * j));
      default:
        return load64(b, v, p, 0).flatMap(x => [x, signed ? I(b, 'shr_s', x, K(31)) : K(0)]);
    }
  }),
  'v128.load_splat': withK((v, b, cx, K) => {
    const p = cx.one(v.arg(0));
    switch (shapeOf(v)) {
      case 'i8x16': {
        const w = I(b, 'mul', load(b, v, p, 'i32.load8_u', 0), K(0x01010101));
        return [w, w, w, w];
      }
      case 'i16x8': {
        const w = I(b, 'mul', load(b, v, p, 'i32.load16_u', 0), K(0x00010001));
        return [w, w, w, w];
      }
      case 'i32x4': {
        const w = load(b, v, p, 'i32.load', 0);
        return [w, w, w, w];
      }
      default: {
        const [lo, hi] = load64(b, v, p, 0);
        return [lo, hi, lo, hi];
      }
    }
  }),
  'v128.load_zero': withK((v, b, cx, K) => {
    const p = cx.one(v.arg(0));
    return shapeOf(v) === 'i32x4' ? [load(b, v, p, 'i32.load', 0), K(0), K(0), K(0)] : [...load64(b, v, p, 0), K(0), K(0)];
  }),
  'v128.load_lane': withK((v, b, cx, K) => {
    const p = cx.one(v.arg(0));
    const w = cx.quad(v.arg(1));
    const shape = shapeOf(v),
      i: number = v.attrs.lane;
    if (shape === 'i64x2') {
      const out = [...w];
      [out[2 * i], out[2 * i + 1]] = load64(b, v, p, 0);
      return out;
    }
    return insert(b, K, w, shape, i, load(b, v, p, LANE_LOAD[shape], 0));
  }),
  'v128.store_lane': withK((v, b, cx, K) => {
    const p = cx.one(v.arg(0));
    const w = cx.quad(v.arg(1));
    const i: number = v.attrs.lane;
    switch (shapeOf(v)) {
      case 'i8x16':
        store(b, v, p, 'i32.store8', 0, shrU(b, K, w[i >> 2], 8 * (i & 3)));
        break;
      case 'i16x8':
        store(b, v, p, 'i32.store16', 0, shrU(b, K, w[i >> 1], 16 * (i & 1)));
        break;
      case 'i32x4':
        store(b, v, p, 'i32.store', 0, w[i]);
        break;
      default:
        store(b, v, p, 'i32.store', 0, w[2 * i]);
        store(b, v, p, 'i32.store', 4, w[2 * i + 1]);
    }
    return [];
  }),

  // ---------------------------------------------------------------- lanes
  'v128.splat': withK((v, b, cx, K) => {
    const x = cx.one(v.arg(0));
    switch (shapeOf(v)) {
      case 'i8x16': {
        const w = I(b, 'mul', I(b, 'and', x, K(0xff)), K(0x01010101));
        return [w, w, w, w];
      }
      case 'i16x8': {
        const w = I(b, 'mul', I(b, 'and', x, K(0xffff)), K(0x00010001));
        return [w, w, w, w];
      }
      case 'i32x4':
        return [x, x, x, x];
      case 'f32x4': {
        const w = b['i32.reinterpret_f32'](x);
        return [w, w, w, w];
      }
      default: {
        const [lo, hi] = proj2(b, b[shapeOf(v) === 'i64x2' ? 'i64.split' : 'f64.split'](x));
        return [lo, hi, lo, hi];
      }
    }
  }),
  'v128.extract_lane': withK((v, b, cx, K) => [lane(b, K, cx.quad(v.arg(0)), shapeOf(v), v.attrs.lane, v.attrs.signed ?? true)]),
  'v128.replace_lane': withK((v, b, cx, K) => insert(b, K, cx.quad(v.arg(0)), shapeOf(v), v.attrs.lane, cx.one(v.arg(1)))),
  // byte i of the result is byte lanes[i] of the 32 bytes a, c: a whole word when four indices name one, else bytes
  'v128.shuffle': withK((v, b, cx, K) => {
    const src = [...cx.quad(v.arg(0)), ...cx.quad(v.arg(1))];
    const idx: number[] = v.attrs.lanes;
    return [0, 1, 2, 3].map(k => {
      const q = idx.slice(4 * k, 4 * k + 4);
      if (q[0] % 4 === 0 && q.every((x, j) => x === q[0] + j)) return src[q[0] >> 2];
      return orAll(
        b,
        q.map((x, j) => {
          const w = src[x >> 2],
            m = x & 3;
          if (m === j) return and(b, K, w, 0xff << (8 * j));
          return place(b, K, m === 3 ? shrU(b, K, w, 24) : and(b, K, shrU(b, K, w, 8 * m), 0xff), 8, 8 * j);
        }),
      );
    });
  }),
  // a where c has ones, b where it has zeros: b ^ ((a ^ b) & c)
  'v128.bitselect': (v, b, cx) => {
    const [a, d, c] = [cx.quad(v.arg(0)), cx.quad(v.arg(1)), cx.quad(v.arg(2))];
    return a.map((x, k) => I(b, 'xor', d[k], I(b, 'and', I(b, 'xor', x, d[k]), c[k])));
  },

  // ---------------------------------------------------------------- the lane-wise families
  'v128.unop': withK((v, b, cx, K) => rule(UNOP, v)(b, K, cx.quad(v.arg(0)))),
  'v128.binop': withK((v, b, cx, K) => rule(BINOP, v)(b, K, cx.quad(v.arg(0)), cx.quad(v.arg(1)))),
  'v128.compare': withK((v, b, cx, K) => rule(COMPARE, v)(b, K, cx.quad(v.arg(0)), cx.quad(v.arg(1)))),
  'v128.shift': withK((v, b, cx, K) => {
    const n = v.arg(1);
    const k = n.kind === 'i32.const' ? (n.attrs.value as number) : null;
    return rule(SHIFT, v)(b, K, cx.quad(v.arg(0)), cx.one(n), k);
  }),
  'v128.test': withK((v, b, cx, K) => [rule(TEST, v)(b, K, cx.quad(v.arg(0)))]),
};

/** the lowerings of the lane-wise families, by Wasm name (exported for CTK-009's mutation script, which swaps entries) */
export const V128_RULES = { unop: UNOP, binop: BINOP, compare: COMPARE, shift: SHIFT, test: TEST };

/** the names of the lane-wise instructions this pass lowers (for the tests: every one of simd.ts's must be here) */
export const V128_LOWERED: ReadonlySet<string> = new Set([
  ...Object.keys(UNOP),
  ...Object.keys(BINOP),
  ...Object.keys(COMPARE),
  ...Object.keys(SHIFT),
  ...Object.keys(TEST),
]);

/** the v128 pass: a wasm module to a wasm-rv32 module without v128 values */
export const v128Pass = splitPass({ name: 'rv32-v128', type: 'v128', cases: V128_CASES });

/** whether a module of the wasm IR has a v128 anywhere: a value, a parameter or result, a call's or a global's type */
export function hasV128(mod: { fns: readonly any[] }): boolean {
  for (const f of mod.fns) {
    if (f.meta.params?.includes('v128') || f.meta.results?.includes('v128')) return true;
    for (const v of f.values() as V[]) {
      if (v.type === 'v128') return true;
      const ty = v.attrs.ty;
      if (typeof ty === 'string' && ty.split(',').includes('v128')) return true;
      if (v.args.some((a: V) => a.type === 'v128')) return true;
    }
  }
  return false;
}
