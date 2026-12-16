import { asFloat, asFraction, binary, formats, isFloat, negate, negative, roundTo, zero } from './real.ts';
import type { Binary, Components, Fail, FloatFormat, FloatValue, Fraction, Real } from './real.ts';

const ZERO: Fraction = [0n, 1n], ONE: Fraction = [1n, 1n];

function precision(...args: Components[]): FloatFormat | undefined {
  let f: FloatFormat | undefined;
  for (const z of args) for (const x of [z.real, z.imag]) {
    if (x !== undefined && isFloat(x)) {
      if (x.format === 'double') return 'double';
      f = 'single';
    }
  }
  return f;
}

/** Coerce each component once. Accumulate both products of a component in
 * exact arithmetic, so even an overflowing square in a divisor is harmless. */
export function complexBinary(op: Binary, a: Components, b: Components, fail: Fail): Components {
  const format = precision(a, b);
  const convert = (x: Real) => format ? asFloat(x, format, fail) : x;
  const x = convert(a.real), u = convert(b.real);
  const y = a.imag === undefined ? undefined : convert(a.imag);
  const v = b.imag === undefined ? undefined : convert(b.imag);
  if (op === '+' || op === '-') {
    // A real operand leaves the other imaginary component unchanged, even -0.
    const imag = v === undefined ? y : y !== undefined ? binary(op, y, v, fail)
      : op === '+' ? v : negate(v);
    return { real: binary(op, x, u, fail), imag };
  }
  if (v === undefined) return { real: binary(op, x, u, fail), imag: y === undefined ? undefined : binary(op, y, u, fail) };
  if (op === '*' && y === undefined) return { real: binary('*', x, u, fail), imag: binary('*', x, v, fail) };

  const product = (m: Real, n: Real) => binary('*', asFraction(m), asFraction(n), fail);
  const norm = op === '/' ? binary('+', product(u, u), product(v, v), fail) : undefined;
  // m*n + p*q, optionally divided by the squared norm. A sum at exact
  // cancellation is +0. Two negative zero terms sum to -0 instead.
  function component(m: Real, n: Real, p?: Real, q?: Real): Real {
    let sum = product(m, n);
    let minusZero = zero(sum) && negative(m) !== negative(n);
    if (p !== undefined && q !== undefined) {
      sum = binary('+', sum, product(p, q), fail);
      minusZero = minusZero && negative(p) !== negative(q);
    }
    if (norm) sum = binary('/', sum, norm, fail);
    if (!format) return sum;
    if (minusZero && zero(sum)) return { format, value: -0 };
    return asFloat(sum, format, fail);
  }
  return op === '*'
    ? { real: component(x, u, y, negate(v)), imag: component(x, v, y, u) }
    : { real: component(x, u, y, v), imag: component(x, negate(v), y, u) };
}

function integerPower(base: Components, exponent: bigint, fail: Fail): Components {
  // Invert first. Raising a large float to a positive power and then
  // taking its reciprocal can overflow before a representable result.
  function combine(op: '*' | '/', a: Components, b: Components) {
    return a.imag === undefined && b.imag === undefined
      ? { real: binary(op, a.real, b.real, fail) } : complexBinary(op, a, b, fail);
  }
  if (exponent < 0n) {
    base = combine('/', { real: ONE }, base);
    exponent = -exponent;
  }
  let result: Components | undefined;
  while (exponent) {
    if (exponent & 1n) result = result ? combine('*', result, base) : base;
    exponent >>= 1n;
    if (exponent) base = combine('*', base, base);
  }
  return result!;
}

// Approximation starts here. Rectangular pairs are local binary64 values,
// not Lisp values. Only the final components are rounded to the result format.
type Pair = [real: number, imag: number];
const sign = (x: number) => x < 0 || Object.is(x, -0) ? -1 : 1;
const scalar = (x: Real) => isFloat(x) ? x.value : roundTo(x[0], x[1], 'double').value;
const components = (z: Components): Pair => [scalar(z.real), scalar(z.imag ?? ZERO)];

// LOG and angular functions can accept rational arguments outside binary64.
// Reduce by a common power of two only if the largest component needs it.
function polarInputs(z: Components): [number, number, number] {
  const [x, y] = components(z);
  const m = Math.max(Math.abs(x), Math.abs(y));
  if (Number.isFinite(m) && (m !== 0 || zero(z.real) && zero(z.imag ?? ZERO))) return [x, y, 0];
  const exponent = (v: Real) => {
    const [n, d] = asFraction(v);
    return n ? (n < 0n ? -n : n).toString(2).length - d.toString(2).length : -Infinity;
  };
  const k = Math.max(exponent(z.real), exponent(z.imag ?? ZERO));
  const scale = (v: Real) => {
    if (zero(v)) return scalar(v);
    const [n, d] = asFraction(v);
    return k < 0 ? roundTo(n << BigInt(-k), d, 'double').value : roundTo(n, d << BigInt(k), 'double').value;
  };
  return [scale(z.real), scale(z.imag ?? ZERO), k];
}

function logRadius(x: number, y: number) {
  const a = Math.max(Math.abs(x), Math.abs(y)), b = Math.min(Math.abs(x), Math.abs(y));
  return Math.log(a) + Math.log1p((b / a) ** 2) / 2;
}

function logarithm(z: Components, fail: Fail): Pair {
  const [x, y, k] = polarInputs(z);
  if (x === 0 && y === 0) fail('DIVISION-BY-ZERO');
  // Near the unit circle x²+y²-1 may be far smaller than the rounding
  // error of either square. Calculate that difference before rounding.
  const m = Math.max(Math.abs(x), Math.abs(y));
  if (!k && m >= 0.5 && m <= 1) {
    const square = (v: Real) => binary('*', asFraction(v), asFraction(v), fail);
    const norm = binary('+', square(z.real), square(z.imag ?? ZERO), fail);
    const delta = binary('-', norm, ONE, fail);
    return [Math.log1p(scalar(delta)) / 2, Math.atan2(y, x)];
  }
  return [logRadius(x, y) + k * Math.LN2, Math.atan2(y, x)];
}

function sqrtPair(x: number, y: number): Pair {
  const scale = Math.max(Math.abs(x), Math.abs(y));
  if (scale === 0) return [0, y];
  const a = Math.abs(x) / scale;
  const large = Math.sqrt(scale) * Math.sqrt((Math.hypot(a, y / scale) + a) / 2);
  const small = y / (2 * large);
  return x < 0 ? [Math.abs(small), sign(y) * large] : [large, small];
}

// For z = cos(u+iv), A = (|z+1|+|z-1|)/2 = cosh(v) and x = A cos(u).
// Form the distances to both foci. Compute A - max(1, |x|) by
// rationalizing the differences; subtracting directly loses tiny y.
function ellipse(x: number, y: number, scale: number) {
  const a = Math.abs(x), b = Math.abs(y);
  // Beyond this radius the relative correction to the asymptotic
  // distance is O(1/|z|^2), smaller than binary64 spacing at one.
  if (scale || Math.max(a, b) > 1 / Math.sqrt(Number.EPSILON))
    return { asin: Math.atan2(x, b), acos: Math.atan2(b, x), distance: logRadius(x, y) + (scale + 1) * Math.LN2 };
  const r = Math.hypot(a + 1, b), s = Math.hypot(a - 1, b);
  const A = (r + s) / 2;
  // sqrt(A - max(a,1)) = b*sqrt((1/near + 1/far)/2). Factor
  // out the smaller denominator before dividing, even for subnormals.
  const near = s + Math.abs(a - 1), far = r + a + 1;
  const root = b === 0 ? 0 : b / Math.sqrt(near) * Math.sqrt((1 + near / far) / 2);
  const sine = (a >= 1 ? root : Math.sqrt((1 - a) + root * root)) * Math.sqrt(A + a);
  const sinh = (a <= 1 ? root : Math.sqrt((a - 1) + root * root)) * Math.sqrt(A + 1);
  return { asin: Math.atan2(x, sine), acos: Math.atan2(sine, x), distance: Math.asinh(sinh) };
}

// Re(atanh z) = log(|1+z|/|1-z|)/2. Use log1p for a small
// distance ratio and a log difference when the quotient overflows.
function atanhPair(x: number, y: number, fail: Fail): Pair {
  const a = Math.abs(x), b = Math.abs(y), m = Math.max(a, b);
  if (a === 1 && b === 0) fail('DIVISION-BY-ZERO');
  if (m > Math.sqrt(Number.MAX_VALUE / 2)) {
    const u = x / m, v = y / m;
    return [(u / (u * u + v * v)) / m, sign(y) * Math.PI / 2];
  }
  const r = Math.hypot(1 - a, b), t = (a / r) * 4 / r;
  const real = Number.isFinite(t) ? Math.log1p(t) / 4 : (logRadius(1 + a, b) - Math.log(r)) / 2;
  return [sign(x) * real, Math.atan2(2 * y, (1 - a) * (1 + a) - b * b) / 2];
}

function tanPair(x: number, y: number): Pair {
  const s = Math.sin(x), c = Math.cos(x), b = Math.abs(y);
  if (b === 0) return [Math.tan(x), y];
  // As b grows, divide numerator and denominator by exp(2*b)/4.
  // Near a real pole, use the sum of squares without subtraction.
  if (b >= 1) {
    const e = Math.exp(-2 * b), d = (1 - e) ** 2 + 4 * e * c * c;
    return [4 * e * s * c / d, sign(y) * (1 - e * e) / d];
  }
  const sh = Math.sinh(y), d = c * c + sh * sh;
  return [s * c / d, sh * Math.cosh(y) / d];
}

// exp(x) can overflow while both rectangular components remain finite.
// Zero factors must keep their sign even if the half exponential overflows.
function scaledExp(x: number, factor: number) {
  if (factor === 0) return factor;
  const a = Math.exp(x);
  if (Number.isFinite(a)) return a * factor;
  const half = Math.exp(x / 2);
  return (half * factor) * half;
}

function exponential(x: number, y: number): Pair {
  return [scaledExp(x, Math.cos(y)), scaledExp(x, Math.sin(y))];
}

function trig(op: string, x: number, y: number): Pair {
  const hyperbolic = op === 'SINH' || op === 'COSH';
  const a = hyperbolic ? y : x, b = hyperbolic ? x : y;
  const s = Math.sin(a), c = Math.cos(a);
  const [even, odd] = op === 'SIN' || op === 'SINH' ? [s, c] : [c, op === 'COS' ? -s : s];
  const ch = Math.cosh(b), sh = Math.sinh(b);
  // When cosh overflows the exp(-|b|) term is already negligible.
  const e = Number.isFinite(ch) ? even * ch : scaledExp(Math.abs(b), even / 2);
  const o = Number.isFinite(sh) ? odd * sh : scaledExp(Math.abs(b), sign(b) * odd / 2);
  return op === 'SINH' ? [o, e] : [e, o];
}

function inverse(op: string, x: number, y: number, scale: number, fail: Fail): Pair {
  if (op === 'ATANH') return atanhPair(x, y, fail);
  if (op === 'ATAN') {
    const [r, i] = atanhPair(-y, x, fail);
    return [i, -r];
  }
  if (op === 'ASINH') {
    const h = ellipse(-y, x, scale);
    return [sign(x) * h.distance, -h.asin];
  }
  const h = ellipse(x, y, scale);
  if (op === 'ASIN') return [h.asin, sign(y) * h.distance];
  if (op === 'ACOS') return [h.acos, -sign(y) * h.distance];
  return [h.distance, sign(y) * h.acos];
}

/** The caller checks argument count and real-only arguments (CIS and
 * two-argument ATAN). Preserve the original component types until dispatch. */
export function elementary(op: string, args: Components[], fail: Fail): Components {
  const [a, b] = args, real = a.imag === undefined;
  const given = precision(...args), format = given ?? 'single';
  const double = (value: number): FloatValue => ({ format: 'double', value });
  const checked = (value: number, rounding: 'arithmetic' | 'explicit' = 'arithmetic') => {
    if (Number.isNaN(value)) fail('FLOATING-POINT-INVALID-OPERATION');
    if (!Number.isFinite(value)) fail('FLOATING-POINT-OVERFLOW');
    return asFloat(double(value), format, fail, rounding);
  };
  // EXP and nonzero real powers have no zero result in their domain.
  // Keep representable subnormals. Detect loss to zero both in the host
  // computation and when narrowing the answer to the Lisp format.
  const power = (value: number) => {
    if (value === 0) fail('FLOATING-POINT-UNDERFLOW');
    return { real: checked(value, 'explicit') };
  };
  const out = (r: number, i?: number): Components =>
    i === undefined ? { real: checked(r) } : { real: checked(r), imag: checked(i) };
  // A rounded binary64 value carries no inexact flag. For one-argument
  // transcendental functions whose only tiny root is zero, a nonzero
  // rational or float input gives an inexact tiny answer even at equality
  // with its argument (for instance sin of the smallest positive double).
  const transcendental = (r: number) => {
    const answer = checked(r);
    if (Math.abs(answer.value) < 2 ** formats[format].min && !zero(a.real))
      fail('FLOATING-POINT-UNDERFLOW');
    return { real: answer };
  };
  const isZero = (z: Components) => zero(z.real) && zero(z.imag ?? ZERO);
  const [x, y] = components(a);

  if (op === 'CONJUGATE') return real ? a : { real: a.real, imag: negate(a.imag!) };
  if (op === 'ABS') {
    if (real) return { real: negative(a.real) ? negate(a.real) : a.real };
    return out(Math.hypot(x, y));
  }
  if (op === 'SIGNUM') {
    if (isZero(a)) return a;
    if (real) return isFloat(a.real) ? out(sign(x)) : { real: negative(a.real) ? negate(ONE) : ONE };
    const [u, v] = polarInputs(a), m = Math.max(Math.abs(u), Math.abs(v));
    const r = u / m, i = v / m, length = Math.hypot(r, i);
    return out(r / length, i / length);
  }
  if (op === 'PHASE' || op === 'ATAN' && b) {
    const [r, i] = polarInputs(b ? { real: b.real, imag: a.real } : a);
    return out(Math.atan2(i, r));
  }
  if (op === 'LOG') {
    if (b && isZero(b)) return out(0);
    const [r, i] = logarithm(a, fail);
    if (!b) return real && i === 0 ? out(r) : out(r, i);
    const [u, v] = logarithm(b, fail);
    if (real && b.imag === undefined && i === 0 && v === 0) {
      if (u === 0) fail('DIVISION-BY-ZERO');
      return out(r / u);
    }
    const z = complexBinary('/', { real: double(r), imag: double(i) }, { real: double(u), imag: double(v) }, fail);
    return out(...components(z));
  }
  if (op === 'EXPT') {
    const exponent = b.real;
    const integer = b.imag === undefined && !isFloat(exponent) && exponent[1] === 1n;
    if (isZero(b)) {
      if (!given) return { real: ONE };
      return real && b.imag === undefined ? out(1) : out(1, 0);
    }
    if (isZero(a)) {
      if (negative(exponent) || zero(exponent)) fail('DIVISION-BY-ZERO');
      if (!given && (integer || b.imag !== undefined)) return { real: ZERO };
      if (real && b.imag === undefined) return out(integer && (exponent[0] & 1n) ? x : 0);
      return out(0, 0);
    }
    if (integer) {
      const n = exponent[0];
      const unit = (v: Real) => isFloat(v) ? Math.abs(v.value) === 1 : v[0] === v[1] || v[0] === -v[1];
      if (real && unit(a.real)) {
        const result = negative(a.real) && (n & 1n) ? -1 : 1;
        return given ? out(result) : { real: result === 1 ? ONE : negate(ONE) };
      }
      if (zero(a.real) && a.imag !== undefined && unit(a.imag)) {
        // Pure imaginary units have period four even for bignum exponents.
        const index = Number((negative(a.imag) ? -n : n) & 3n);
        const r = [1, 0, -1, 0][index], i = [0, 1, 0, -1][index];
        return given ? out(r, i) : { real: [BigInt(r), 1n], imag: [BigInt(i), 1n] };
      }
      return integerPower(a, n, fail);
    }
    const [u, v] = components(b);
    if (real && b.imag === undefined && (!negative(a.real) || isFloat(exponent) && Number.isInteger(u))) {
      const p = Number.isFinite(x) && x !== 0 ? Math.pow(x, u) : Math.exp(u * logarithm(a, fail)[0]);
      return power(p);
    }
    if (b.imag === undefined && u === 0.5) return out(...sqrtPair(x, y));
    const [log, angle] = logarithm(a, fail);
    const radius = u * log - v * angle;
    if (Math.exp(radius) === 0) fail('FLOATING-POINT-UNDERFLOW');
    if (real && b.imag === undefined && negative(a.real)) {
      // Reduce the angle modulo two turns of PI before converting to a
      // host angle. Half-integer powers lie exactly on the imaginary axis.
      const [n, d] = asFraction(exponent);
      const rem = n % (2n * d);
      if (d === 2n) return out(0, ((n & 3n) === 1n ? 1 : -1) * Math.exp(radius));
      return out(...exponential(radius, Math.PI * scalar([rem, d])));
    }
    return out(...exponential(radius, u * angle + v * log));
  }
  if (op === 'CIS') return out(Math.cos(x), Math.sin(x));
  if (op === 'SQRT') return real && x >= 0 ? out(Math.sqrt(x)) : out(...sqrtPair(x, y));
  if (op === 'EXP') {
    if (real) return power(Math.exp(x));
    if (Math.exp(x) === 0) fail('FLOATING-POINT-UNDERFLOW');
    return out(...exponential(x, y));
  }

  // Rounding 1+δ to one can change a real answer into a pole or lose
  // its imaginary part. Evaluate the small distance in rational arithmetic
  // before using the half-angle identities at either branch point.
  if (real && !isFloat(a.real) && Math.abs(x) === 1 && a.real[1] !== 1n) {
    const [n, d] = a.real, delta = (n < 0n ? -n : n) - d;
    const outside = delta > 0n, s = sign(x);
    if (op === 'ATANH') {
      const ratio = binary('/', binary('+', ONE, a.real, fail), binary('-', ONE, a.real, fail), fail);
      const r = logarithm({ real: ratio }, fail)[0] / 2;
      return outside ? out(r, s * Math.PI / 2) : out(r);
    }
    if (op === 'ASIN' || op === 'ACOS' || op === 'ACOSH') {
      const root = Math.sqrt(scalar([outside ? delta : -delta, 2n * d]));
      const angle = 2 * (outside ? Math.asinh(root) : Math.asin(root));
      const theta = (s > 0 ? 0 : Math.PI) + (outside ? 0 : s * angle);
      if (op === 'ASIN') return outside ? out(s * Math.PI / 2, -s * angle) : out(Math.PI / 2 - theta);
      if (op === 'ACOS') return outside ? out(theta, s * angle) : out(theta);
      return outside && s > 0 ? out(angle) : out(outside ? angle : 0, theta);
    }
  }

  if (real) {
    switch (op) {
      case 'SIN': return transcendental(Math.sin(x));
      case 'COS': return out(Math.cos(x));
      case 'TAN': return transcendental(Math.tan(x));
      case 'SINH': return transcendental(Math.sinh(x));
      case 'COSH': return out(Math.cosh(x));
      case 'TANH': return transcendental(Math.tanh(x));
      case 'ATAN': return transcendental(Math.atan(x));
      case 'ASINH': return Number.isFinite(x) ? transcendental(Math.asinh(x))
        : out(sign(x) * (logarithm(a, fail)[0] + Math.LN2));
      case 'ACOSH': if (x >= 1) return out(Number.isFinite(x) ? Math.acosh(x) : logarithm(a, fail)[0] + Math.LN2); break;
      case 'ASIN': if (Math.abs(x) <= 1) return transcendental(Math.asin(x)); break;
      case 'ACOS': if (Math.abs(x) <= 1) return out(Math.acos(x)); break;
      case 'ATANH': if (Math.abs(x) < 1) return transcendental(Math.atanh(x)); break;
    }
  }
  switch (op) {
    case 'SIN': case 'COS': case 'SINH': case 'COSH': return out(...trig(op, x, y));
    case 'TAN': return out(...tanPair(x, y));
    case 'TANH': {
      const [r, i] = tanPair(-y, x);
      return out(i, -r);
    }
    case 'ASIN': case 'ACOS': case 'ATAN': case 'ASINH': case 'ACOSH': case 'ATANH': {
      // Real inputs select the CL principal branch. For complex inputs a
      // signed zero explicitly selects the corresponding limiting side.
      const fromBelow = (op === 'ASIN' || op === 'ACOS') && x > 1 || op === 'ATANH' && x < -1;
      const fromLeft = (op === 'ATAN' && y > 1 || op === 'ASINH' && y < -1) && !isFloat(a.real) && zero(a.real);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        // A rational argument too large for double still has a representable
        // inverse sine or cosine. Restore its binary exponent in log |z|.
        if (op === 'ATANH' && zero(a.real)) return out(0, Math.atan(y));
        if (op === 'ATAN' || op === 'ATANH') fail('FLOATING-POINT-UNDERFLOW');
        const [u, v, k] = polarInputs(a);
        return out(...inverse(op, fromLeft ? -0 : u, real && fromBelow ? -0 : v, k, fail));
      }
      return out(...inverse(op, fromLeft ? -0 : x, real && fromBelow ? -0 : y, 0, fail));
    }
    default: throw Error('unknown elementary operation ' + op);
  }
}
