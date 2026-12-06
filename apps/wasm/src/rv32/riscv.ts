// riscv.ts — the meaning of the RV32IM and RV32F instructions that the legalized IR (`wasm-rv32`) names, where it
// differs from Wasm's: division without traps, the high half of a product, fmin/fmax that return the other operand of
// a NaN, conversions to integers that saturate under a static rounding mode, comparisons and sign injection. Values are
// as in the wasm IR: an i32 is a signed number, an f32 its bit pattern (an unsigned number). No exception flags are
// kept: the compiled code never reads fcsr.
//
// The F semantics are ported from the Typed port's RV32 interpreter (`apps/typed/src/backend/rv32-interp.ts` on
// branch ctk-005/typed: `shiftRound`, `toInt`, `fminmax`, `fcompare`, the fsgnj formula). This file is kept small on
// purpose: `packages/rv32` will have the full emulator, and these helpers can then be taken from it.

/** the static rounding modes of an F instruction (its rm field) */
export const RM = { rne: 0, rtz: 1, rdn: 2, rup: 3, rmm: 4 } as const;
export type RoundingMode = keyof typeof RM;

// ------------------------------------------------------------------ M extension
/** mulh: the high 32 bits of the signed 64-bit product */
export const mulh = (a: number, b: number): number => Number((BigInt(a | 0) * BigInt(b | 0)) >> 32n) | 0;
/** mulhu: the high 32 bits of the unsigned 64-bit product */
export const mulhu = (a: number, b: number): number => Number((BigInt(a >>> 0) * BigInt(b >>> 0)) >> 32n) | 0;
/** div: x/0 = -1, INT_MIN/-1 = INT_MIN (no trap) */
export const div = (a: number, b: number): number => (b === 0 ? -1 : a === -0x80000000 && b === -1 ? a : (a / b) | 0);
/** divu: x/0 = 2^32 - 1 */
export const divu = (a: number, b: number): number => (b === 0 ? -1 : ((a >>> 0) / (b >>> 0)) | 0);
/** rem: x%0 = x, INT_MIN%-1 = 0; the sign of the dividend */
export const rem = (a: number, b: number): number => (b === 0 ? a : a === -0x80000000 && b === -1 ? 0 : (a % b) | 0);
/** remu: x%0 = x */
export const remu = (a: number, b: number): number => (b === 0 ? a : ((a >>> 0) % (b >>> 0)) | 0);

// ------------------------------------------------------------------ F extension, on bit patterns
const SIGN = 0x80000000;
const NAN = 0x7fc00000;
const isNaN32 = (b: number): boolean => (b & 0x7fffffff) > 0x7f800000;
const isInf = (b: number): boolean => (b & 0x7fffffff) === 0x7f800000;
const isZero = (b: number): boolean => (b & 0x7fffffff) === 0;
const sigOf = (b: number): bigint => BigInt(b & 0x7f800000 ? (b & 0x7fffff) | 0x800000 : b & 0x7fffff);
const expOf = (b: number): number => (b & 0x7f800000 ? ((b >>> 23) & 255) - 150 : -149);

/** sig >> shift, rounded with rm for a value of the given sign */
function shiftRound(sign: number, sig: bigint, shift: number, rm: number): bigint {
  if (shift <= 0) return sig << BigInt(-shift);
  const q = sig >> BigInt(shift),
    r = sig - (q << BigInt(shift)),
    half = 1n << BigInt(shift - 1);
  if (r === 0n) return q;
  const up =
    rm === RM.rne
      ? r > half || (r === half && (q & 1n) === 1n)
      : rm === RM.rdn
        ? sign === 1
        : rm === RM.rup
          ? sign === 0
          : rm === RM.rmm
            ? r >= half
            : false;
  return up ? q + 1n : q;
}

/**
 * fcvt.w.s (signed) and fcvt.wu.s (unsigned) under a static rounding mode: a result out of range after rounding
 * saturates, and a NaN converts to the largest integer (2^31 - 1, or 2^32 - 1 unsigned); -inf and negative values
 * that round below 0 give the smallest (INT_MIN, or 0 unsigned). Returns a signed i32 number.
 */
export function fcvtWS(a: number, rm: RoundingMode, unsigned: boolean): number {
  const sign = a >>> 31;
  const nan = isNaN32(a);
  const saturated = () => (unsigned ? (sign && !nan ? 0 : -1) : sign && !nan ? -0x80000000 : 0x7fffffff);
  if (nan || isInf(a)) return saturated();
  if (isZero(a)) return 0;
  const q = shiftRound(sign, sigOf(a), -expOf(a), RM[rm]);
  const v = sign ? -q : q;
  if (unsigned ? v < 0n || v > 0xffffffffn : v < -0x80000000n || v > 0x7fffffffn) return saturated();
  return Number(BigInt.asIntN(32, v));
}

const scratch = new DataView(new ArrayBuffer(4));
const valueOf = (b: number): number => {
  scratch.setUint32(0, b);
  return scratch.getFloat32(0);
};
const bitsOf = (x: number): number => {
  scratch.setFloat32(0, x);
  return scratch.getUint32(0);
};

/** fcvt.s.w and fcvt.s.wu with rm = RNE: an integer to the nearest f32 (ties to even); never a NaN or -0 */
export const fcvtSW = (a: number, unsigned: boolean): number => bitsOf(Math.fround(unsigned ? a >>> 0 : a | 0));

// -0 < +0; neither operand is a NaN
const order = (b: number): number => (b & SIGN ? -(b & 0x7fffffff) - 1 : b);
/** fmin.s and fmax.s: a NaN operand gives the other operand; two NaNs give the canonical NaN; -0 < +0 */
export function fminmax(a: number, b: number, max: boolean): number {
  if (isNaN32(a)) return isNaN32(b) ? NAN : b >>> 0;
  if (isNaN32(b)) return a >>> 0;
  return (order(a) < order(b) === max ? b : a) >>> 0;
}

/** feq.s, flt.s, fle.s: 1 or 0; any NaN operand gives 0 */
export function fcmp(a: number, b: number, kind: 'eq' | 'lt' | 'le'): number {
  if (isNaN32(a) || isNaN32(b)) return 0;
  const x = valueOf(a),
    y = valueOf(b);
  return Number(kind === 'eq' ? x === y : kind === 'lt' ? x < y : x <= y);
}

/** fsgnj.s (b's sign), fsgnjn.s (b's sign inverted), fsgnjx.s (the signs xored): bit operations, NaN payloads kept */
export const fsgnj = (a: number, b: number): number => ((a & 0x7fffffff) | (b & SIGN)) >>> 0;
export const fsgnjn = (a: number, b: number): number => ((a & 0x7fffffff) | (~b & SIGN)) >>> 0;
export const fsgnjx = (a: number, b: number): number => (a ^ (b & SIGN)) >>> 0;
