// num.ts — the floating-point pieces of Tix's meaning: the binary32 fused multiply-add, IEEE 754-2019 `minimum` and
// `maximum` (a NaN propagates, -0 is below +0), and the running error bound under Tix's checking format. Ported from
// the workbench's src/stdlib/num/{fma,minmax,error-bound}.ts and src/tensor/error-bound.ts.

const bits = new Float64Array(1),
  words = new Uint32Array(bits.buffer);
const LOW = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1 ? 0 : 1;
const HIGH = 1 - LOW;
/**
 * `x * y + z` rounded once to binary32, as CUDA's `__fmaf_rn`: the product is exact in binary64, TwoSum gives the
 * binary64 sum and its error, rounding that sum to odd and then to binary32 is the correctly rounded result (Boldo and
 * Melquiond, IEEE Trans. Computers 57(4), 2008). Only for binary32 operands.
 */
export function fmaF32(x: number, y: number, z: number): number {
  const p = x * y,
    s = p + z;
  if (!Number.isFinite(s)) return Math.fround(s);
  const zs = s - p,
    t = p - (s - zs) + (z - zs);
  if (t === 0) return Math.fround(s);
  bits[0] = s;
  if ((words[LOW] & 1) === 0) {
    if (t > 0 === s > 0) words[LOW] += 1;
    else if (words[LOW] === 0) {
      words[LOW] = 0xffffffff;
      words[HIGH] -= 1;
    } else words[LOW] -= 1;
  }
  return Math.fround(bits[0]);
}

/** IEEE 754-2019 `minimum`/`maximum` on numbers: a NaN propagates; -0 is below +0; a tie returns `a`. */
function pick(a: number, b: number, max: boolean): number {
  if (Number.isNaN(a) || Number.isNaN(b)) return NaN;
  const c = a < b ? -1 : a > b ? 1 : !Object.is(a, b) ? (Object.is(a, -0) ? -1 : 1) : 0;
  return max ? (c < 0 ? b : a) : c > 0 ? b : a;
}
export const maximum = (a: number, b: number) => pick(a, b, true);
export const minimum = (a: number, b: number) => pick(a, b, false);

// ---- the running error bound (Higham, Accuracy and Stability of Numerical Algorithms, sections 2.2, 3.3, 4.2) ----
//
// Next to an expression's binary64 value, a number e such that every binary32 evaluation of it, with its sums added in
// any order, is within e. Infinity means no claim. The unit roundoff is 2^-24 widened by 2^-26, because the reference
// is binary64 and its transcendentals are within one ulp (the workbench's src/tensor/error-bound.ts states the sum).

export const U = 2 ** -24 * (1 + 2 ** -26);
export const ETA = 2 ** -150;
export const FLT_MAX = (2 - 2 ** -23) * 2 ** 127;
export type BoundOp = '+' | '-' | '*' | '/' | 'neg' | 'max' | 'min' | 'exp' | 'log' | 'sqrt' | 'tanh';

function claim(y: number, e: number): number {
  return Math.abs(y) + e <= FLT_MAX ? e : Infinity;
}
function rounded(y: number, p: number): number {
  return claim(y, p + U * (Math.abs(y) + p) + ETA);
}
export function constantBound(c: number): number {
  return claim(c, Math.abs(Math.fround(c) - c));
}
export function opBound(op: BoundOp, a: number, ea: number, b: number, eb: number, y: number): number {
  switch (op) {
    case '+':
    case '-':
      return claim(y, ea + eb + U * (Math.abs(y) + ea + eb));
    case '*':
      return rounded(y, Math.abs(a) * eb + Math.abs(b) * ea + ea * eb);
    case '/':
      return eb < Math.abs(b) ? rounded(y, (ea + Math.abs(y) * eb) / (Math.abs(b) - eb)) : Infinity;
    case 'neg':
      return ea;
    case 'max':
    case 'min':
      return claim(y, Math.max(ea, eb));
    case 'exp':
      return rounded(y, y * Math.expm1(ea));
    case 'log':
      return ea < a ? rounded(y, -Math.log1p(-ea / a)) : Infinity;
    case 'sqrt':
      return ea <= a ? rounded(y, Math.sqrt(a) - Math.sqrt(a - ea)) : Infinity;
    case 'tanh': {
      const t = Math.tanh(Math.max(0, Math.abs(a) - ea));
      return rounded(y, ea < Infinity ? ea * (1 - t * t) : Infinity);
    }
  }
}
/** A sum of `n` terms in any order: `errors` sums the terms' bounds, `magnitudes` their |term| + bound. */
export function sumBound(n: number, magnitudes: number, errors: number): number {
  if (n <= 1) return errors < Infinity ? errors : Infinity;
  const k = (n - 1) * U,
    gamma = k / (1 - k);
  return k < 1 && (1 + gamma) * magnitudes <= FLT_MAX ? errors + gamma * magnitudes : Infinity;
}
export function fmaBound(a: number, ea: number, b: number, eb: number, _c: number, ec: number, y: number): number {
  return rounded(y, Math.abs(a) * eb + Math.abs(b) * ea + ea * eb + ec);
}
/** A fused sum of `n` products in any order, each step `acc = fma(x, y, acc)` from +0. */
export function fusedSumBound(n: number, magnitudes: number, errors: number): number {
  if (n === 0) return 0;
  const k = n * U,
    gamma = k / (1 - k),
    eta = n * ETA * (1 + gamma);
  return k < 1 && (1 + gamma) * magnitudes + eta <= FLT_MAX ? errors + gamma * magnitudes + eta : Infinity;
}
