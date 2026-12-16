import { complexBinary, elementary } from './complex.ts';
import { fault, typeFault } from './faults.ts';
import { floatOperation } from './floats.ts';
import type { Heap, Word, WordKind } from './heap.ts';
import { integer } from './bounds.ts';
import { list } from './list.ts';
import type { Registration } from './primitives.ts';
import { asFloat, asFraction, binary, commonFormat, compare, isFloat, negate, negative, zero } from './real.ts';
import type { Binary, Components, Fail, FloatFormat, Fraction, Real } from './real.ts';
import type { World } from './world.ts';

const ZERO: Fraction = [0n, 1n], ONE: Fraction = [1n, 1n];
const rational = (k: WordKind) => integer(k) || k === 'ratio';
export const real = (k: WordKind) => rational(k) || k === 'float';
export const numeric = (k: WordKind) => real(k) || k === 'complex';

// Project immutable heap values only after the caller has checked their kinds.
export function realValue(h: Heap, w: Word): Real {
  switch (h.kind(w)) {
    case 'float': return { value: h.floatValue(w), format: h.floatFormat(w) };
    case 'ratio': return [h.integerValue(h.get(w, 0)), h.integerValue(h.get(w, 1))];
    default: return [h.integerValue(w), 1n];
  }
}

export function components(h: Heap, w: Word): Components {
  return h.kind(w) === 'complex'
    ? { real: realValue(h, h.get(w, 0)), imag: realValue(h, h.get(w, 1)) }
    : { real: realValue(h, w) };
}

export function encodeReal(h: Heap, x: Real): Word {
  if (isFloat(x)) return h.float(x.value, x.format);
  return x[1] === 1n ? h.integer(x[0]) : h.ratio(x[0], x[1]);
}

export function encode(h: Heap, x: Components): Word {
  const { real, imag } = x;
  if (imag === undefined) return encodeReal(h, real);
  return h.scope(keep => h.complex(keep(encodeReal(h, real)), encodeReal(h, imag)));
}

export function arithmeticFault(w: World, op: string, args: Word[]): Fail {
  return kind => fault(kind.toLowerCase().replaceAll('-', ' '), kind, {
    OPERATION: w.cl(op), OPERANDS: list(w.heap, args),
  });
}

export function compareReal(h: Heap, a: Word, b: Word): bigint {
  return compare(realValue(h, a), realValue(h, b));
}

export function equalNumbers(h: Heap, a: Word, b: Word): boolean {
  const x = components(h, a), y = components(h, b);
  return compare(x.real, y.real) === 0n && compare(x.imag ?? ZERO, y.imag ?? ZERO) === 0n;
}

/** The equality key forgets representation and the sign of zero, as = does. */
export function numberKey(h: Heap, w: Word) {
  const x = components(h, w);
  const key = (r: Real) => asFraction(r).join('/');
  return key(x.real) + ',' + key(x.imag ?? ZERO);
}

function apply(op: Binary, a: Components, b: Components, fail: Fail): Components {
  return a.imag === undefined && b.imag === undefined
    ? { real: binary(op, a.real, b.real, fail) } : complexBinary(op, a, b, fail);
}

function fold(op: Binary, xs: Components[], fail: Fail): Components {
  if (!xs.length) return { real: op === '+' ? ZERO : ONE };
  const first = xs[0];
  if (xs.length === 1) {
    if (op === '/') return apply('/', { real: ONE }, first, fail);
    if (op === '-') return { real: negate(first.real), imag: first.imag && negate(first.imag) };
    return first;
  }
  // Heap complex components already share a format. Select precision for the
  // entire call so a late double controls earlier intermediate roundings.
  let format: FloatFormat | undefined;
  for (const x of xs) if (isFloat(x.real)) {
    format = x.real.format;
    if (format === 'double') break;
  }
  const widen = (x: Components) => format ? {
    real: asFloat(x.real, format, fail), imag: x.imag && asFloat(x.imag, format, fail),
  } : x;
  let acc = widen(first);
  for (let i = 1; i < xs.length; i++) acc = apply(op, acc, widen(xs[i]), fail);
  return acc;
}

export function installArithmetic(w: World, { one, test, define }: Registration) {
  const { heap: h } = w;
  const check = (x: Word) => {
    if (!numeric(h.kind(x))) typeFault(w, x, 'NUMBER', 'expected a number');
  };
  const number = (x: Word) => { check(x); return components(h, x); };
  const scalar = (x: Word) => {
    if (!real(h.kind(x))) typeFault(w, x, 'REAL', 'expected a real');
    return realValue(h, x);
  };

  test('INTEGERP', 1, ([x]) => integer(h.kind(x)));
  test('RATIONALP', 1, ([x]) => rational(h.kind(x)));
  test('FLOATP', 1, ([x]) => h.kind(x) === 'float');
  test('REALP', 1, ([x]) => real(h.kind(x)));
  test('COMPLEXP', 1, ([x]) => h.kind(x) === 'complex');
  test('NUMBERP', 1, ([x]) => numeric(h.kind(x)));
  test('ZEROP', 1, ([x]) => {
    const z = number(x);
    return zero(z.real) && zero(z.imag ?? ZERO);
  });
  test('PLUSP', 1, ([x]) => compare(scalar(x), ZERO) > 0n);
  test('MINUSP', 1, ([x]) => compare(scalar(x), ZERO) < 0n);
  test('=', [1], args => {
    args.forEach(check);
    return args.every((x, i) => i === 0 || equalNumbers(h, args[0], x));
  });
  test('/=', [1], args => {
    args.forEach(check);
    return new Set(args.map(x => numberKey(h, x))).size === args.length;
  });
  for (const op of ['<', '>', '<=', '>=']) test(op, [1], args => {
    const xs = args.map(scalar);
    for (let i = 1; i < xs.length; i++) {
      const c = compare(xs[i - 1], xs[i]);
      if (op === '<' ? c >= 0n : op === '>' ? c <= 0n : op === '<=' ? c > 0n : c < 0n) return false;
    }
    return true;
  });
  for (const op of ['MIN', 'MAX']) one(op, [1], args => {
    const xs = args.map(scalar);
    let best = 0;
    for (let i = 1; i < xs.length; i++) {
      const c = compare(xs[i], xs[best]);
      if (op === 'MIN' ? c < 0n : c > 0n) best = i;
    }
    return args[best];
  });

  for (const op of ['+', '-', '*', '/'] as const)
    one(op, [op === '+' || op === '*' ? 0 : 1], args =>
      encode(h, fold(op, args.map(number), arithmeticFault(w, op, args))));
  for (const op of ['+', '-'] as const) one('1' + op, 1, args =>
    encode(h, apply(op, number(args[0]), { real: ONE }, arithmeticFault(w, '1' + op, args))));
  for (const [index, op] of ['NUMERATOR', 'DENOMINATOR'].entries()) one(op, 1, ([x]) => {
    const k = h.kind(x);
    if (!rational(k)) typeFault(w, x, 'RATIONAL', 'expected a rational');
    return k === 'ratio' ? h.get(x, index) : index ? h.integer(1n) : x;
  });

  one('COMPLEX', [1, 2], args => {
    const [x, y = 0n] = args, a = scalar(x), b = scalar(y);
    const format = commonFormat(a, b);
    if (!format) return h.complex(x, y);
    const fail = arithmeticFault(w, 'COMPLEX', args);
    return encode(h, { real: asFloat(a, format, fail), imag: asFloat(b, format, fail) });
  });
  one('REALPART', 1, ([x]) => {
    check(x);
    return h.kind(x) === 'complex' ? h.get(x, 0) : x;
  });
  one('IMAGPART', 1, ([x]) => {
    if (h.kind(x) === 'complex') return h.get(x, 1);
    const r = scalar(x);
    return isFloat(r) ? h.float(negative(r) ? -0 : 0, r.format) : 0n;
  });
  for (const op of ['ABS', 'SIGNUM', 'PHASE', 'CONJUGATE', 'CIS', 'SQRT', 'EXPT', 'EXP', 'LOG',
    'SIN', 'COS', 'TAN', 'ASIN', 'ACOS', 'ATAN', 'SINH', 'COSH', 'TANH', 'ASINH', 'ACOSH', 'ATANH']) {
    one(op, op === 'EXPT' ? 2 : op === 'LOG' || op === 'ATAN' ? [1, 2] : 1, args => {
      const reals = op === 'CIS' || op === 'ATAN' && args.length === 2;
      const xs = reals ? args.map(x => ({ real: scalar(x) })) : args.map(number);
      return encode(h, elementary(op, xs, arithmeticFault(w, op, args)));
    });
  }

  const floats = (x: Word) => {
    if (h.kind(x) !== 'float') typeFault(w, x, 'FLOAT', 'expected a float');
    return realValue(h, x);
  };
  const integral = (x: Word) => {
    if (!integer(h.kind(x))) typeFault(w, x, 'INTEGER', 'expected an integer');
    return realValue(h, x);
  };
  const packet = (op: string, args: Word[], values: Real[]) => {
    const results = floatOperation(op, values, arithmeticFault(w, op, args));
    return h.scope(keep => results.map(x => keep(encodeReal(h, x))));
  };
  for (const op of ['RATIONAL', 'RATIONALIZE']) define(op, 1, args => packet(op, args, args.map(scalar)));
  for (const op of ['FLOOR', 'CEILING', 'TRUNCATE', 'ROUND', 'FFLOOR', 'FCEILING', 'FTRUNCATE', 'FROUND', 'MOD', 'REM'])
    define(op, op === 'MOD' || op === 'REM' ? 2 : [1, 2], args => packet(op, args, args.map(scalar)));
  for (const op of ['FLOAT-RADIX', 'FLOAT-DIGITS', 'FLOAT-PRECISION', 'DECODE-FLOAT', 'INTEGER-DECODE-FLOAT'])
    define(op, 1, args => packet(op, args, args.map(floats)));
  define('FLOAT-SIGN', [1, 2], args => packet('FLOAT-SIGN', args, args.map(floats)));
  define('SCALE-FLOAT', 2, args => packet('SCALE-FLOAT', args, [floats(args[0]), integral(args[1])]));
  define('FLOAT', [1, 2], args => packet('FLOAT', args, args.map((x, i) => i ? floats(x) : scalar(x))));
}
