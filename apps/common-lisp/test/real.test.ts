import assert from 'node:assert/strict';
import test from 'node:test';
import { asFloat, asFraction, binary, compare, gcd, negate, normalize, roundTo, type Fail, type FloatFormat, type FloatValue, type Fraction } from '../src/world/real.ts';

const fail: Fail = kind => { throw Error(kind); };
const f = (value: number, format: FloatFormat = 'double'): FloatValue => ({ value, format });
const one: Fraction = [1n, 1n];

test('the rational core reduces signs, cancels before products and compares mathematical values', () => {
  const n = 1n << 1024n;
  assert.equal(gcd(0n, 0n), 0n);
  assert.equal(gcd(-10n, -6n), 2n);
  assert.deepEqual(normalize(0n, -n), [0n, 1n]);
  assert.deepEqual(normalize(-3n * n, -7n * n), [3n, 7n]);
  assert.deepEqual(binary('*', [-n, 3n], [9n, n], fail), [-3n, 1n]);
  assert.deepEqual(binary('/', [n, 3n], [-n, 3n], fail), [-1n, 1n]);
  assert.deepEqual(binary('+', [1n, 6n], [-2n, 15n], fail), [1n, 30n]);
  assert.deepEqual(binary('-', [-1n, 6n], [1n, 3n], fail), [-1n, 2n]);
  assert.deepEqual(asFraction(f(0.1)), [3602879701896397n, 36028797018963968n]);
  assert.ok(compare([1n, 10n], f(0.1)) < 0n);
  assert.equal(compare(f(-0), [0n, 1n]), 0n);
  assert.equal(compare(f(1), one), 0n);
  assert.deepEqual(binary('+', [1n, 10n], f(0.1), fail), f(0.2));
  assert.throws(() => binary('/', one, [0n, 1n], fail), /DIVISION-BY-ZERO/);
});

test('all normal exponents round-trip through exact fractions at both edges and odd significands', () => {
  for (const [format, p, min, max] of [['single', 24, -126, 127], ['double', 53, -1022, 1023]] as const) {
    for (let e = min; e <= max; e++) {
      for (const s of [2 ** (p - 1), 2 ** (p - 1) + 1, -(2 ** p - 1)]) {
        const x = s * 2 ** (e - p + 1);
        const [n, d] = asFraction(f(x, format));
        assert.equal(gcd(n, d), 1n);
        const y = roundTo(n, d, format);
        assert.equal(y.value, x);
        assert.equal(y.inexact, false);
      }
    }
  }
});

test('direct rounding distinguishes midpoint, both sides, overflow carry and signed underflow', () => {
  for (const [format, p, max, least] of [['single', 24, 127, -149], ['double', 53, 1023, -1074]] as const) {
    const unit = 1n << BigInt(p + 54), half = 1n << 54n;
    for (const sign of [1n, -1n]) for (const k of [0n, 1n]) for (const offset of [-1n, 0n, 1n]) {
      const n = sign * (unit + (2n * k + 1n) * half + offset);
      const steps = offset > 0n || offset === 0n && k === 1n ? k + 1n : k;
      const value = Number(sign) * (1 + Number(steps) * 2 ** (1 - p));
      assert.deepEqual(roundTo(n, unit, format), { value, inexact: true });
    }
    const end = 1n << BigInt(max + 1), gap = 1n << BigInt(max - p + 1);
    assert.equal(roundTo(end - gap / 2n - 1n, 1n, format).value, Number(end - gap));
    assert.equal(roundTo(end - gap / 2n, 1n, format).value, Infinity);
    assert.deepEqual(roundTo(-end, 1n, format), { value: -Infinity, inexact: true });
    assert.deepEqual(roundTo(-1n, 2n << BigInt(-least), format), { value: -0, inexact: true });
    assert.equal(roundTo(-3n, 2n << BigInt(-least), format).value, -2 * 2 ** least);
    // At the normal boundary an inexact tie rounds up, so no after-round tiny signal.
    const edge: Fraction = [(1n << BigInt(p)) - 1n, 2n << BigInt(-least)];
    assert.deepEqual(asFloat(edge, format, fail), f(2 ** (least + p - 1), format));
  }
});

test('IEEE signs survive projection at binary zero results and unary negation', () => {
  for (const a of [0, -0]) for (const b of [0, -0]) {
    const x = f(a, 'single'), y = f(b);
    assert.deepEqual(negate(x), f(-a, 'single'));
    assert.deepEqual(binary('+', x, y, fail), f(a + b));
    assert.deepEqual(binary('-', x, y, fail), f(a - b));
    assert.deepEqual(binary('*', x, y, fail), f(a * b));
    assert.throws(() => binary('/', x, y, fail), /DIVISION-BY-ZERO/);
    for (const v of [1, -1]) {
      assert.deepEqual(binary('/', x, f(v), fail), f(a / v));
      assert.deepEqual(binary('*', f(v), x, fail), f(v * a));
      assert.deepEqual(binary('+', f(v), f(-v), fail), f(0));
      assert.deepEqual(binary('-', f(v), f(v), fail), f(0));
    }
  }
});

test('arithmetic permits exact subnormals, signals tiny inexact results and detects overflow', () => {
  for (const [format, least, largest] of [
    ['single', 2 ** -149, (2 ** 24 - 1) * 2 ** 104],
    ['double', Number.MIN_VALUE, Number.MAX_VALUE],
  ] as const) {
    const x = f(least, format), y = f(largest, format);
    assert.deepEqual(binary('/', f(2 * least, format), [2n, 1n], fail), x);
    for (const k of [1, 3]) assert.throws(() => binary('/', f(k * least, format), [2n, 1n], fail), /UNDERFLOW/);
    assert.throws(() => binary('+', y, y, fail), /OVERFLOW/);
    assert.deepEqual(binary('/', y, y, fail), f(1, format));
  }
});

test('arithmetic on represented floats agrees with rounding their exact rational result', () => {
  // Both signs, first and last subnormal, the normal threshold, rounding at
  // 1 from either side, the last normal, and the same significands at a
  // separation where a binary32 sum stops fitting its destination.
  for (const [format, p, min, max] of [['single', 24, -126, 127], ['double', 53, -1022, 1023]] as const) {
    const step = 2 ** (1 - p), tiny = 2 ** (min - p + 1), normal = 2 ** min;
    const fractions = [1 - step / 2, 1, 1 + step, 1.5, 2 - step];
    const values = [tiny, tiny * 2, tiny * 3, normal - tiny, normal, normal + tiny,
      ...fractions, ...fractions.map(x => x * 2 ** -p), ...fractions.map(x => x * 2 ** max)];
    const xs = values.flatMap(v => [f(v, format), f(-v, format)]);
    for (const a of xs) for (const b of xs) for (const op of ['+', '-', '*', '/'] as const) {
      const exact = binary(op, asFraction(a), asFraction(b), fail);
      let expected: FloatValue;
      try { expected = asFloat(exact, format, fail); }
      catch (e) {
        assert(e instanceof Error && /UNDERFLOW|OVERFLOW/.test(e.message));
        assert.throws(() => binary(op, a, b, fail), { message: e.message });
        continue;
      }
      assert.deepEqual(binary(op, a, b, fail), expected, a.value + op + b.value);
    }
  }
});
