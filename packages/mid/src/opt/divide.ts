// opt/divide.ts — division by a constant as multiplication (CTK-JS-017 design-doc/01 §5.2, D9): T. Granlund and P.
// Montgomery, "Division by Invariant Integers using Multiplication" (PLDI 1994); H. Warren, Hacker's Delight, 2nd ed.,
// ch. 10. simplify.ts calls `divideByConstant` for `div_u`, `div_s`, `rem_u` and `rem_s` by a constant d that is not 0,
// ±1 or a power of two (its own rules take those); the magic numbers are computed here at compile time with BigInt.
//
//   unsigned   q = ⌊x·m / 2^p⌋ for every x < 2^w, where p is the smallest p ≥ w with 2^p ≤ m·d ≤ 2^p + 2^(p−w) for
//              m = ⌈2^p / d⌉ (GM theorem 4.2). m may need w + 1 bits: then m = 2^w + m′ and q = ⌊(⌊x·m′ / 2^w⌋ + x) /
//              2^(p−w)⌋, the sum taken without overflow (i32: in 64 bits; i64: as t + ((x − t) >> 1), one bit less).
//              A divisor above 2^(w−1) gives q = x ≥ d.
//   signed     q = ⌊x·m / 2^p⌋ + (1 if x < 0), toward zero, for d > 1, where p is the smallest p ≥ w with 2^p < m·d ≤
//              2^p + 2^(p−w+1) for m = ⌊2^p / d⌋ + 1 (GM theorem 5.1); m < 2^w. A negative d divides by −d and negates
//              (x / d = −(x / −d) toward zero); x / MIN is x = MIN.
//   i32        in 64-bit arithmetic: x extended, one i64.mul by m, a shift, the wrap. No new op: the i64 product of a
//              32-bit operand and a 33-bit magic number is exact.
//   i64        the high half of the 128-bit product: i64.mulh_u, i64.mulh_s (ir.ts), which the backends select (x86-64
//              mul/imul, AArch64 umulh/smulh) and legalizeMid expands into four 32 × 32 products elsewhere.
//   rem        x − q·d, in wrapping arithmetic (the signed remainder has the dividend's sign, as q rounds toward zero);
//              by a negative d it is the remainder by −d.
//   exact      a division with the `exact` fact (x a multiple of d): (x >> k) · d′⁻¹ mod 2^w, d = 2^k·d′ with d′ odd.
//
// The value the rule makes carries no facts; a division by a constant other than 0 (and −1 when signed) cannot trap,
// so its effect goes with it.

import type { AnyBuilder } from '@go-go-golems/compiler-toolkit';
import type { V } from './util.ts';

/** the magic number and shift of unsigned w-bit division by d (2 ≤ d ≤ 2^(w−1), not a power of two) */
export function magicUnsigned(w: number, d: bigint): { m: bigint; p: number } {
  const W = BigInt(w);
  for (let p = w; ; p++) {
    const P = 1n << BigInt(p);
    const m = (P + d - 1n) / d;
    if (m * d - P <= 1n << (BigInt(p) - W)) return { m, p };
  }
}

/** the magic number and shift of signed w-bit division by d (3 ≤ d < 2^(w−1), not a power of two) */
export function magicSigned(w: number, d: bigint): { m: bigint; p: number } {
  const W = BigInt(w);
  for (let p = w; ; p++) {
    const P = 1n << BigInt(p);
    const m = P / d + 1n;
    if (m * d - P <= 1n << (BigInt(p) - W + 1n)) return { m, p };
  }
}

/** the inverse of an odd d modulo 2^w (Newton's iteration: each step doubles the bits that are right) */
export function inverseOdd(w: number, d: bigint): bigint {
  const mod = (x: bigint) => BigInt.asUintN(w, x);
  let x = mod(d); // right to 3 bits: d·d ≡ 1 (mod 8) for odd d
  for (let bits = 3; bits < w; bits *= 2) x = mod(x * (2n - mod(d * x)));
  return x;
}

type Op = 'div_u' | 'div_s' | 'rem_u' | 'rem_s';

/**
 * x op d for a constant d (signed in w's range, as intOf gives it) that is not 0, ±1 or a power of two (a negative power
 * of two is taken here: it divides by the positive one, which simplify's own rule then takes): the replacement, built
 * with b, or null when the rule does not apply (d = MIN).
 */
export function divideByConstant(b: AnyBuilder, w: 'i32' | 'i64', op: Op, x: V, d: bigint, exact: boolean): V | null {
  const B = b as unknown as Record<string, (...a: unknown[]) => V>;
  const width = w === 'i32' ? 32 : 64;
  const k = (n: bigint): V => (w === 'i32' ? B['i32.const'](Number(BigInt.asIntN(32, n))) : B['i64.const'](BigInt.asIntN(64, n)));
  const k64 = (n: bigint): V => B['i64.const'](BigInt.asIntN(64, n));
  const signed = op.endsWith('_s');
  const min = -(1n << BigInt(width - 1));
  // 0 traps, ±1 is an identity (or, signed by −1, a trap at MIN), MIN is rare
  if (d === 0n || d === 1n || d === -1n || (signed && d === min)) return null;
  const ud = BigInt.asUintN(width, d);
  if (!signed && (ud & (ud - 1n)) === 0n) return null;
  if (signed) {
    const a = d < 0n ? -d : d;
    if ((a & (a - 1n)) === 0n && d > 0n) return null;
    // by a negative d: the remainder is the remainder by −d; the quotient its negation (the power of two of −d is
    // simplify's own rule, which takes the new division next)
    if (d < 0n) return op === 'rem_s' ? B[`${w}.rem_s`](x, k(a)) : B[`${w}.sub`](k(0n), exact ? B[`${w}.div_s`](x, k(a), { exact: true }) : B[`${w}.div_s`](x, k(a)));
  }
  const isDiv = op.startsWith('div');
  if (isDiv && exact) {
    let s = 0;
    let odd = ud;
    while ((odd & 1n) === 0n) (odd >>= 1n), s++;
    const shifted = s ? B[`${w}.${signed ? 'shr_s' : 'shr_u'}`](x, k(BigInt(s))) : x;
    return B[`${w}.mul`](shifted, k(inverseOdd(width, odd)));
  }
  const q = signed ? quotientSigned(B, w, x, d, k, k64) : quotientUnsigned(B, w, x, ud, k, k64);
  return isDiv ? q : B[`${w}.sub`](x, B[`${w}.mul`](q, k(d)));
}

type Bld = Record<string, (...a: unknown[]) => V>;

function quotientUnsigned(B: Bld, w: 'i32' | 'i64', x: V, d: bigint, k: (n: bigint) => V, k64: (n: bigint) => V): V {
  const width = w === 'i32' ? 32 : 64;
  // above half the range the quotient is 0 or 1
  if (d > 1n << BigInt(width - 1)) return w === 'i32' ? B['i32.ge_u'](x, k(d)) : B['i64.extend_i32_u'](B['i64.ge_u'](x, k(d)));
  const { m, p } = magicUnsigned(width, d);
  const big = m >= 1n << BigInt(width);
  if (w === 'i32') {
    const x64 = B['i64.extend_i32_u'](x);
    if (!big) return B['i32.wrap_i64'](B['i64.shr_u'](B['i64.mul'](x64, k64(m)), k64(BigInt(p))));
    const t = B['i64.shr_u'](B['i64.mul'](x64, k64(m - (1n << 32n))), k64(32n));
    return B['i32.wrap_i64'](B['i64.shr_u'](B['i64.add'](t, x64), k64(BigInt(p - 32))));
  }
  if (!big) {
    const t = B['i64.mulh_u'](x, k64(m));
    return p > 64 ? B['i64.shr_u'](t, k64(BigInt(p - 64))) : t;
  }
  const t = B['i64.mulh_u'](x, k64(m - (1n << 64n)));
  const sum = B['i64.add'](B['i64.shr_u'](B['i64.sub'](x, t), k64(1n)), t);
  return p - 65 > 0 ? B['i64.shr_u'](sum, k64(BigInt(p - 65))) : sum;
}

function quotientSigned(B: Bld, w: 'i32' | 'i64', x: V, d: bigint, k: (n: bigint) => V, k64: (n: bigint) => V): V {
  const width = w === 'i32' ? 32 : 64;
  const { m, p } = magicSigned(width, d);
  if (w === 'i32') {
    // |x| ≤ 2^31 and m < 2^32: the product is exact in a signed i64
    const t = B['i32.wrap_i64'](B['i64.shr_s'](B['i64.mul'](B['i64.extend_i32_s'](x), k64(m)), k64(BigInt(p))));
    return B['i32.sub'](t, B['i32.shr_s'](x, k(31n)));
  }
  // m ≥ 2^63 reads as m − 2^64 signed: the high half is then x less, which the sum gives back
  let t = B['i64.mulh_s'](x, k64(m));
  if (m >= 1n << 63n) t = B['i64.add'](t, x);
  if (p > 64) t = B['i64.shr_s'](t, k64(BigInt(p - 64)));
  return B['i64.sub'](t, B['i64.shr_s'](x, k64(63n)));
}
