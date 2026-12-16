/** Finite numeric values between primitive argument decoding and packet publication. */
export type Fraction = readonly [n: bigint, d: bigint];
export type FloatFormat = 'single' | 'double';
export type FloatValue = { value: number, format: FloatFormat };
export type Real = Fraction | FloatValue;
export type Components = { real: Real, imag?: Real };
export type Binary = '+' | '-' | '*' | '/';
export type Fail = (kind: 'DIVISION-BY-ZERO' | 'FLOATING-POINT-OVERFLOW' |
  'FLOATING-POINT-UNDERFLOW' | 'FLOATING-POINT-INVALID-OPERATION') => never;

// IEEE significand width (including the hidden bit) and unbiased normal exponent bounds.
export const formats = {
  single: { digits: 24, min: -126, max: 127 },
  double: { digits: 53, min: -1022, max: 1023 },
} as const;

export function isFloat(x: Real): x is FloatValue { return 'format' in x; }

export function zero(x: Real): boolean { return isFloat(x) ? x.value === 0 : x[0] === 0n; }
/** Sign bit, including negative zero. MINUSP instead uses mathematical comparison. */
export function negative(x: Real): boolean {
  return isFloat(x) ? x.value < 0 || Object.is(x.value, -0) : x[0] < 0n;
}

export function commonFormat(a: Real, b: Real): FloatFormat | undefined {
  if (isFloat(a) && a.format === 'double' || isFloat(b) && b.format === 'double') return 'double';
  if (isFloat(a) || isFloat(b)) return 'single';
}

export function gcd(a: bigint, b: bigint): bigint {
  if (a < 0n) a = -a;
  if (b < 0n) b = -b;
  while (b) [a, b] = [b, a % b];
  return a;
}

export function normalize(n: bigint, d: bigint): Fraction {
  if (!d) throw Error('zero denominator');
  if (d < 0n) { n = -n; d = -d; }
  if (d === 1n) return [n, d];
  const g = gcd(n, d);
  return [n / g, d / g];
}

/** |value| = significand * 2^exponent. Omit trailing padding of widened singles. */
export function decompose({ value, format }: FloatValue) {
  const bits = new BigUint64Array(new Float64Array([value]).buffer)[0];
  const negative = (bits >> 63n) !== 0n;
  if (value === 0) return { negative, significand: 0n, exponent: 0 };
  const biased = Number((bits >> 52n) & 2047n);
  const significand = (bits & ((1n << 52n) - 1n)) | (biased ? 1n << 52n : 0n);
  const exponent = (biased || 1) - 1023 - 52;
  // A widened single contains 29 extra low bits, and more if it was subnormal.
  const { digits, min } = formats[format];
  const drop = Math.max(53 - digits, min - digits + 1 - exponent);
  return { negative, significand: significand >> BigInt(drop), exponent: exponent + drop };
}

/** Mathematical projection intentionally forgets the sign of zero. */
export function asFraction(x: Real): Fraction {
  if (!isFloat(x)) return x;
  const { negative, significand, exponent } = decompose(x);
  const n = negative ? -significand : significand;
  return exponent < 0 ? normalize(n, 1n << BigInt(-exponent)) : [n << BigInt(exponent), 1n];
}

export function compare(x: Real, y: Real): bigint {
  const [a, b] = asFraction(x), [c, d] = asFraction(y);
  return a * d - b * c;
}

/** Round n/d once at destination precision. Report a carry beyond range as infinity.
 * Readers and arithmetic apply different policies to an inexact subnormal. */
export function roundTo(n: bigint, d: bigint, format: FloatFormat) {
  if (!d) throw Error('zero denominator');
  if (d < 0n) { n = -n; d = -d; }
  if (n === 0n) return { value: 0, inexact: false };
  const negative = n < 0n;
  if (negative) n = -n;
  const { digits, min, max } = formats[format];
  let exponent = n.toString(2).length - d.toString(2).length;
  if ((n >> BigInt(exponent)) < d) exponent--;
  if (exponent > max) return { value: negative ? -Infinity : Infinity, inexact: true };
  const shift = Math.max(exponent, min) - digits + 1;
  if (shift > 0) d <<= BigInt(shift);
  else n <<= BigInt(-shift);
  const q = n / d, twice = 2n * (n % d);
  const up = twice > d || (twice === d && (q & 1n) !== 0n);
  const magnitude = Number(up ? q + 1n : q) * 2 ** shift;
  const x = magnitude >= 2 ** (max + 1) ? Infinity : magnitude;
  return { value: negative ? -x : x, inexact: twice !== 0n };
}

export function asFloat(x: Real, format: FloatFormat, fail: Fail, mode: 'arithmetic' | 'explicit' = 'arithmetic'): FloatValue {
  if (isFloat(x)) {
    if (x.format === format) return x;
    if (format === 'double' || x.value === 0) return { value: x.value, format };
  }
  const [n, d] = asFraction(x);
  const { value, inexact } = roundTo(n, d, format);
  if (!Number.isFinite(value)) fail('FLOATING-POINT-OVERFLOW');
  if (inexact && Math.abs(value) < 2 ** formats[format].min && (mode === 'arithmetic' || value === 0))
    fail('FLOATING-POINT-UNDERFLOW');
  return { value, format };
}

export function negate(x: Real): Real {
  return isFloat(x) ? { value: -x.value, format: x.format } : [-x[0], x[1]];
}

function combine(op: Binary, [a, b]: Fraction, [c, d]: Fraction, fail: Fail): Fraction {
  if (op === '+' || op === '-') {
    const g = gcd(b, d);
    return normalize(a * (d / g) + (op === '+' ? c : -c) * (b / g), b * (d / g));
  }
  if (op === '/') {
    if (!c) return fail('DIVISION-BY-ZERO');
    [c, d] = c < 0n ? [-d, -c] : [d, c];
  }
  // Both inputs are reduced. Cancel across the product before multiplying.
  const left = gcd(a, d), right = gcd(c, b);
  return [a / left * (c / right), b / right * (d / left)];
}

export function binary(op: Binary, a: Real, b: Real, fail: Fail): Real {
  const format = commonFormat(a, b);
  if (!format) return combine(op, asFraction(a), asFraction(b), fail);
  const x = asFloat(a, format, fail), y = asFloat(b, format, fail);
  if (op === '/' && y.value === 0) return fail('DIVISION-BY-ZERO');
  // Both inputs have already rounded to the destination. A single product
  // needs at most 48 bits. A sum near a single midpoint fits in 53 bits,
  // and the normalized quotient of two 24-bit significands cannot lie
  // within a binary64 half-ulp of a single midpoint unless exactly on it.
  const raw = op === '+' ? x.value + y.value : op === '-' ? x.value - y.value :
    op === '*' ? x.value * y.value : x.value / y.value;
  const value = format === 'single' ? Math.fround(raw) : raw;
  if (!Number.isFinite(value)) return fail('FLOATING-POINT-OVERFLOW');
  // A sum or difference below min-normal is an exact multiple of the
  // least subnormal. Products and quotients may lose bits there. The
  // host exposes no inexact flag, so compare just those cases exactly.
  if ((op === '*' || op === '/') && Math.abs(value) < 2 ** formats[format].min &&
      x.value !== 0 && y.value !== 0) {
    const exact = combine(op, asFraction(x), asFraction(y), fail);
    if (compare(exact, { value, format }) !== 0n) return fail('FLOATING-POINT-UNDERFLOW');
  }
  return { value, format };
}
