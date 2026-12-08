// f32.ts — f32 on IEEE bit patterns, as the target (RV32F) computes it. An f32 value is carried as its bits in a signed
// i32: in locals, memory, constants and results, so NaN payloads and the sign of zero are exact. min and max follow
// RV32F (IEEE 754-2019 minimumNumber/maximumNumber: a NaN loses to a number, -0 is below +0); a NaN result is the
// canonical NaN. Ported from the workbench's src/typed/f32.ts and src/stdlib/num/binary32.ts.

export const CANONICAL_NAN = 0x7fc00000;
const SIGN = -0x80000000;

const F = new Float32Array(1);
const I = new Int32Array(F.buffer);

export function fromBits(bits: number): number {
  I[0] = bits;
  return F[0];
}
export function toBits(x: number): number {
  if (x !== x) return CANONICAL_NAN;
  F[0] = x;
  return I[0];
}
export const isNaNBits = (b: number): boolean => (b & 0x7fffffff) > 0x7f800000;

// the total order of the non-NaN bit patterns (-0 below +0)
const order = (b: number) => (b < 0 ? -(b & 0x7fffffff) - 1 : b);
function minmax(a: number, b: number, max: boolean): number {
  const na = isNaNBits(a),
    nb = isNaNBits(b);
  if (na && nb) return CANONICAL_NAN;
  if (na) return b;
  if (nb) return a;
  const x = order(a),
    y = order(b);
  return max ? (x >= y ? a : b) : x <= y ? a : b;
}
function round(a: number, f: (x: number) => number): number {
  if ((a << 1) >>> 0 >= 0x96000000) return a; // |x| >= 2^23, an infinity or a NaN
  return (toBits(f(fromBits(a))) & 0x7fffffff) | (a & SIGN);
}
function toInt(a: number, unsigned: boolean): number {
  if (isNaNBits(a)) return unsigned ? -1 : 0x7fffffff;
  const t = Math.trunc(fromBits(a));
  if (unsigned) return t < 0 ? 0 : t >= 4294967296 ? -1 : t | 0;
  return t >= 2147483648 ? 0x7fffffff : t < -2147483648 ? -0x80000000 : t | 0;
}

/** f32 x f32 -> f32 */
export const F32_BINARY: Readonly<Record<string, (a: number, b: number) => number>> = {
  fadd: (a, b) => toBits(fromBits(a) + fromBits(b)),
  fsub: (a, b) => toBits(fromBits(a) - fromBits(b)),
  fmul: (a, b) => toBits(fromBits(a) * fromBits(b)),
  fdiv: (a, b) => toBits(fromBits(a) / fromBits(b)),
  fmin: (a, b) => minmax(a, b, false),
  fmax: (a, b) => minmax(a, b, true),
  fcopysign: (a, b) => (a & 0x7fffffff) | (b & SIGN),
};
/** f32 x f32 -> 0 or 1 (false when an operand is a NaN, except fne) */
export const F32_COMPARE: Readonly<Record<string, (a: number, b: number) => number>> = {
  feq: (a, b) => +(fromBits(a) === fromBits(b)),
  fne: (a, b) => +(fromBits(a) !== fromBits(b)),
  flt: (a, b) => +(fromBits(a) < fromBits(b)),
  fgt: (a, b) => +(fromBits(a) > fromBits(b)),
  fle: (a, b) => +(fromBits(a) <= fromBits(b)),
  fge: (a, b) => +(fromBits(a) >= fromBits(b)),
};
/** one operand: f32 -> f32, f32 -> i32, i32 -> f32 */
export const F32_UNARY: Readonly<Record<string, (a: number) => number>> = {
  fneg: a => a ^ SIGN,
  fabs: a => a & 0x7fffffff,
  fsqrt: a => toBits(Math.sqrt(fromBits(a))),
  ffloor: a => round(a, Math.floor),
  fceil: a => round(a, Math.ceil),
  ftrunc: a => round(a, Math.trunc),
  f2i: a => toInt(a, false),
  f2u: a => toInt(a, true),
  f2bits: a => a | 0,
  i2f: a => toBits(a | 0),
  u2f: a => toBits(a >>> 0),
  bits2f: a => a | 0,
};

/** operators whose result is an f32 */
export const F32_RESULT: ReadonlySet<string> = new Set([
  ...Object.keys(F32_BINARY),
  ...['fneg', 'fabs', 'fsqrt', 'ffloor', 'fceil', 'ftrunc', 'i2f', 'u2f', 'bits2f'],
]);
/** operators whose operands are f32 */
export const F32_OPERANDS: ReadonlySet<string> = new Set([
  ...Object.keys(F32_BINARY),
  ...Object.keys(F32_COMPARE),
  ...['fneg', 'fabs', 'fsqrt', 'ffloor', 'fceil', 'ftrunc', 'f2i', 'f2u', 'f2bits'],
]);
/**
 * the f32 operators `fold` evaluates at compile time: rounded to nearest even, or exact. floor, ceil, trunc and the
 * saturating conversions are left to run time.
 */
export const F32_FOLDABLE: ReadonlySet<string> = new Set([
  ...Object.keys(F32_BINARY),
  ...Object.keys(F32_COMPARE),
  ...['fneg', 'fabs', 'fsqrt', 'i2f', 'u2f', 'f2bits', 'bits2f'],
]);

/** an f32 operator on bits (or i32s); undefined for an operator that is not one */
export function f32Op(op: string, a: number, b?: number): number | undefined {
  const bin = F32_BINARY[op] ?? F32_COMPARE[op];
  if (bin) return bin(a, b!);
  const un = F32_UNARY[op];
  return un ? un(a) : undefined;
}

/** the shortest decimal text that reads back as this f32 (`1.5`, `-0`, `inf`, `nan`, `nan:0x7fc00001`) */
export function formatF32(bits: number): string {
  if (isNaNBits(bits)) return bits === CANONICAL_NAN ? 'nan' : `nan:0x${(bits >>> 0).toString(16)}`;
  const x = fromBits(bits);
  if (x === Infinity) return 'inf';
  if (x === -Infinity) return '-inf';
  if (x === 0) return bits < 0 ? '-0' : '0';
  for (let p = 1; p <= 9; p++) {
    const t = x.toPrecision(p);
    if (Math.fround(+t) === x) return String(+t);
  }
  return String(x);
}
