import { asFloat, asFraction, commonFormat, decompose, formats, isFloat, negative, normalize, type Fail, type FloatValue, type Fraction, type Real } from './real.ts';

const integer = (n: bigint): Fraction => [n, 1n];
const width = (n: bigint) => n === 0n ? 0 : n.toString(2).length;

/** Find the simplest positive fraction in a rounding interval with two closed
 * or two open endpoints. Each step removes a common integer part and inverts
 * the residual interval. The two columns reconstruct the continued fraction. */
function simplest(a: bigint, b: bigint, c: bigint, d: bigint, closed: boolean): Fraction {
  let p = 1n, r = 0n, q = 0n, s = 1n;
  for (;;) {
    const k = a / b;
    const first = closed && a % b === 0n ? k : k + 1n;
    if (first * d < c || (closed && first * d === c))
      return [first * p + r, first * q + s];
    // 1/(a/b - k) is an open upper bound at infinity when a/b = k.
    [a, b, c, d] = [d, c - k * d, b, a - k * b];
    [p, r, q, s] = [k * p + r, p, k * q + s, q];
  }
}

function rationalize(x: Real): Fraction {
  if (!isFloat(x)) return x;
  const exact = asFraction(x);
  if (exact[1] === 1n) return exact;
  const { negative, significand: m, exponent: e } = decompose(x);
  const { digits, min } = formats[x.format];
  // Units of 2^(e-2). At a power of two above the normal boundary, the
  // previous spacing is half the next. Subnormal spacing is uniform.
  const asymmetric = m === (1n << BigInt(digits - 1)) && e > min - digits + 1;
  const denominator = 4n << BigInt(-e);
  const [n, d] = simplest(4n * m - (asymmetric ? 1n : 2n), denominator,
    4n * m + 2n, denominator, (m & 1n) === 0n);
  return [negative ? -n : n, d];
}

function scale(x: FloatValue, power: bigint, fail: Fail): FloatValue {
  if (x.value === 0 || !power) return x;
  const { negative, significand, exponent } = decompose(x);
  const { min, max, digits } = formats[x.format];
  const e = power + BigInt(exponent);
  // Bound the shift by the format before using a possibly enormous power.
  const top = e + BigInt(width(significand) - 1);
  if (top > BigInt(max)) return fail('FLOATING-POINT-OVERFLOW');
  if (top < BigInt(min - digits + 1)) return fail('FLOATING-POINT-UNDERFLOW');
  const n = negative ? -significand : significand;
  return asFloat(e < 0n ? normalize(n, 1n << -e) : integer(n << e), x.format, fail);
}

/** The same exact quotient decision supplies all ten operations. The
 * remainder uses the mathematical integer q before any F-format conversion. */
function divide(op: string, x: Real, y: Real, fail: Fail): Real[] {
  const format = commonFormat(x, y);
  if (format) {
    x = asFloat(x, format, fail);
    y = asFloat(y, format, fail);
  }
  const [a, b] = asFraction(x), [c, d] = asFraction(y);
  if (!c) return fail('DIVISION-BY-ZERO');
  const n = a * d, den = b * c;
  let q = n / den;
  const residual = n % den;
  const floating = op[0] === 'F' && op !== 'FLOOR';
  const rule = floating ? op.slice(1) : op;
  if (residual) {
    const step = (n < 0n) === (den < 0n) ? 1n : -1n;
    if ((rule === 'FLOOR' || rule === 'MOD') && step < 0n) q--;
    if (rule === 'CEILING' && step > 0n) q++;
    if (rule === 'ROUND') {
      const twice = 2n * (residual < 0n ? -residual : residual);
      const divisor = den < 0n ? -den : den;
      if (twice > divisor || (twice === divisor && (q & 1n))) q += step;
    }
  }
  let quotient: Real = integer(q);
  if (floating) {
    const precision = format ?? 'single';
    // FROUND converts the integral nearest-even result. The directed F forms
    // retain the sign of the unrounded quotient when its magnitude becomes 0.
    quotient = !q && rule !== 'ROUND' && negative(x) !== negative(y)
      ? { value: -0, format: precision } : asFloat(quotient, precision, fail);
  }
  let remainder: Real = normalize(n - q * den, b * d);
  if (format) {
    // The only way x - q*y can yield -0 is -0 minus +0.
    remainder = !a && negative(x) && negative(quotient) === negative(y)
      ? { value: -0, format } : asFloat(remainder, format, fail);
  }
  return op === 'MOD' || op === 'REM' ? [remainder] : [quotient, remainder];
}

/** Arity and Lisp argument types are checked at primitive registration. */
export function floatOperation(op: string, [x, y]: Real[], fail: Fail): Real[] {
  switch (op) {
    case 'RATIONAL': return [asFraction(x)];
    case 'RATIONALIZE': return [rationalize(x)];
    case 'FLOAT': {
      // RATIONALIZE of a subnormal can have an inexact, nonzero subnormal
      // round trip. Explicit FLOAT permits it even when arithmetic traps.
      const format = y ? (y as FloatValue).format : isFloat(x) ? x.format : 'single';
      return [asFloat(x, format, fail, 'explicit')];
    }
    case 'FLOOR': case 'CEILING': case 'TRUNCATE': case 'ROUND':
    case 'FFLOOR': case 'FCEILING': case 'FTRUNCATE': case 'FROUND':
    case 'MOD': case 'REM':
      return divide(op, x, y ?? integer(1n), fail);
  }
  const input = x as FloatValue;
  const format = input.format;
  switch (op) {
    case 'SCALE-FLOAT': return [scale(input, (y as Fraction)[0], fail)];
    case 'FLOAT-SIGN': {
      const magnitude = y as FloatValue | undefined;
      const value = Math.abs(magnitude?.value ?? 1);
      return [{ value: negative(input) ? -value : value, format: magnitude?.format ?? format }];
    }
    case 'FLOAT-RADIX': return [integer(2n)];
    case 'FLOAT-DIGITS': return [integer(BigInt(formats[format].digits))];
    case 'FLOAT-PRECISION': return [integer(BigInt(width(decompose(input).significand)))];
    case 'INTEGER-DECODE-FLOAT': case 'DECODE-FLOAT': {
      const { negative, significand, exponent } = decompose(input);
      const sign = negative ? -1 : 1;
      if (op === 'INTEGER-DECODE-FLOAT')
        return [integer(significand), integer(BigInt(exponent)), integer(BigInt(sign))];
      const bits = width(significand);
      return [{ value: Number(significand) * 2 ** -bits, format },
        integer(BigInt(exponent + bits)), { value: sign, format }];
    }
    default: throw Error('unknown floating operation ' + op);
  }
}
