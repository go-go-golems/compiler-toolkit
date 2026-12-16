import { test } from 'node:test';
import assert from 'node:assert/strict';
import { complexBinary, elementary } from '../src/world/complex.ts';
import { isFloat } from '../src/world/real.ts';
import type { Binary, Components, Fail, FloatFormat, FloatValue, Fraction } from '../src/world/real.ts';

const fail: Fail = kind => { throw Error(kind); };
const integer = (n: bigint): Fraction => [n, 1n];
const exact = (r: bigint, i?: bigint): Components =>
  i === undefined ? { real: integer(r) } : { real: integer(r), imag: integer(i) };
const z = (r: number, i?: number, format: FloatFormat = 'double'): Components => {
  const f = (x: number): FloatValue => ({ format, value: format === 'double' ? x : Math.fround(x) });
  return i === undefined ? { real: f(r) } : { real: f(r), imag: f(i) };
};
const call = (op: string, ...args: Components[]) => elementary(op, args, fail);
const combine = (op: Binary, a: Components, b: Components) => complexBinary(op, a, b, fail);
const huge = Number.MAX_VALUE, tiny = Number.MIN_VALUE;

function pair(value: Components): [number, number] {
  const { real, imag } = value;
  assert.ok(isFloat(real) && imag !== undefined && isFloat(imag));
  assert.equal(real.format, 'double');
  assert.equal(imag.format, 'double');
  return [real.value, imag.value];
}

test('complex exact arithmetic retains rational numerators across products, quotients and negative powers', () => {
  const a = exact(1n, 2n), b = exact(1n, -2n);
  assert.deepEqual(combine('/', a, b), { real: [-3n, 5n], imag: [4n, 5n] });
  assert.deepEqual(call('EXPT', a, exact(-2n)), { real: [-3n, 25n], imag: [-4n, 25n] });
  assert.deepEqual(call('EXPT', { real: [2n, 3n] }, exact(-100n)), { real: [3n ** 100n, 2n ** 100n] });
  const wide = 1n << 4096n;
  assert.deepEqual(call('EXPT', exact(0n), exact(0n)), exact(1n));
  assert.deepEqual(call('EXPT', exact(1n), exact(wide)), exact(1n));
  assert.deepEqual(call('EXPT', exact(-1n), exact(-wide - 1n)), exact(-1n));
  assert.deepEqual(call('EXPT', exact(0n, -1n), exact(wide + 1n)), exact(0n, -1n));
  assert.deepEqual(call('EXPT', exact(0n), exact(wide)), exact(0n));
  for (const n of [-wide, -1n, 0n, 1n, wide]) {
    const c = exact(n, 1n);
    assert.deepEqual(combine('*', combine('/', c, b), b), c);
    assert.deepEqual(combine('-', combine('+', c, a), a), c);
  }
});

test('finite complex products and quotients round once even at both extremes', () => {
  for (const n of [huge, 2 ** 512, 2 ** -512, tiny]) {
    const a = z(n, n);
    assert.deepEqual(combine('/', a, a), z(1, 0));
    assert.deepEqual(combine('/', a, z(n, -n)), z(0, 1));
  }
  assert.deepEqual(combine('*', z(tiny, tiny), z(0.5, 0.5)), z(0, tiny));
  assert.deepEqual(combine('*', z(0.5, -0.5, 'single'), exact(8n, -2n)), z(3, -5, 'single'));
  assert.deepEqual(combine('+', z(-1, -0, 'single'), z(2)), z(1, -0));
  assert.deepEqual(combine('-', z(-1), z(2, 0)), z(-3, -0));
  assert.deepEqual(combine('*', z(2, -0), z(-2)), z(-4, 0));
  assert.throws(() => combine('*', z(tiny, tiny), z(0.5)), /UNDERFLOW/);
  assert.throws(() => combine('*', z(huge, huge), z(1, -1)), /OVERFLOW/);
});

test('conjugation, absolute value, sign and zero powers distinguish all real representations', () => {
  assert.deepEqual(call('CONJUGATE', exact(1n, -2n)), exact(1n, 2n));
  assert.deepEqual(call('CONJUGATE', z(1, -0)), z(1, 0));
  assert.deepEqual(call('ABS', z(-0)), z(0));
  assert.deepEqual(call('ABS', { real: [-1n, 3n] }), { real: [1n, 3n] });
  assert.deepEqual(call('SIGNUM', exact(-4n)), exact(-1n));
  assert.deepEqual(call('SIGNUM', z(-0)), z(-0));
  assert.deepEqual(call('SIGNUM', z(-0, 0)), z(-0, 0));
  assert.deepEqual(call('SIGNUM', exact(3n, 4n)), z(0.6, 0.8, 'single'));
  assert.deepEqual(call('ABS', exact(3n, 4n)), z(5, undefined, 'single'));
  assert.deepEqual(call('EXPT', z(3, 4), exact(0n)), z(1, 0));
  assert.deepEqual(call('EXPT', exact(0n), { real: [1n, 2n] }), z(0, undefined, 'single'));
  assert.deepEqual(call('EXPT', exact(3n), z(0)), z(1));
  assert.deepEqual(call('EXPT', z(-0), exact(3n)), z(-0));
  assert.deepEqual(call('EXPT', z(-2), z(3)), z(-8));
  assert.deepEqual(call('EXPT', z(-1), z(-1.5)), z(0, 1));
});

test('signed zeros and real defaults select principal values at each cut', () => {
  const pi = Math.PI;
  for (const s of [1, -1]) {
    const below = s * 0;
    assert.deepEqual(call('SQRT', z(-4, below)), z(0, 2 * s));
    assert.deepEqual(call('LOG', z(-1, below)), z(0, s * pi));
    assert.deepEqual(call('PHASE', z(-1, below)), z(s * pi));
    assert.deepEqual(call('ATAN', z(below), z(-1)), z(s * pi));
    assert.deepEqual(call('CIS', z(below)), z(1, below));
    for (const x of [2, -2]) {
      assert.equal(Math.sign(pair(call('ASIN', z(x, below)))[1]), s);
      assert.equal(Math.sign(pair(call('ACOS', z(x, below)))[1]), -s);
      assert.equal(pair(call('ATANH', z(x, below)))[1], s * pi / 2);
      assert.equal(pair(call('ATAN', z(below, x)))[0], s * pi / 2);
      assert.equal(Math.sign(pair(call('ASINH', z(below, x)))[0]), s);
    }
    const [r, i] = pair(call('ACOSH', z(-2, below)));
    assert.ok(r > 0);
    assert.equal(i, s * pi);
  }
  assert.deepEqual(call('ASIN', z(2)), call('ASIN', z(2, -0)));
  assert.deepEqual(call('ACOS', z(-2)), call('ACOS', z(-2, 0)));
  assert.deepEqual(call('ATANH', z(-2)), call('ATANH', z(-2, -0)));
  const atan = call('ATAN', exact(0n, 2n));
  assert.deepEqual(atan.real, z(-pi / 2, undefined, 'single').real);
  const asinh = call('ASINH', exact(0n, -2n));
  assert.ok(isFloat(asinh.real) && asinh.real.value < 0);
  assert.deepEqual(call('SQRT', exact(-4n)), z(0, 2, 'single'));
  assert.deepEqual(call('LOG', z(8), z(2)), z(3));
  assert.deepEqual(call('LOG', z(8), z(0)), z(0));
});

test('domain and range errors use the arithmetic failure callback', () => {
  assert.throws(() => combine('/', exact(2n), z(0, -0)), /DIVISION-BY-ZERO/);
  for (const [name, args] of [
    ['LOG', [exact(0n)]], ['LOG', [z(2), z(1)]], ['ATANH', [z(-1)]],
    ['ATAN', [exact(0n, 1n)]], ['EXPT', [z(0), exact(-1n)]],
  ] as const) assert.throws(() => call(name, ...args), /DIVISION-BY-ZERO/);
  assert.throws(() => call('EXP', z(1024)), /OVERFLOW/);
  assert.throws(() => call('EXP', z(-1024)), /UNDERFLOW/);
  for (const name of ['SIN', 'SINH', 'ATAN', 'ASIN', 'ASINH', 'ATANH', 'TAN', 'TANH']) {
    assert.throws(() => call(name, z(tiny)), /UNDERFLOW/);
    assert.deepEqual(call(name, z(-0)), z(-0));
  }
  assert.throws(() => call('EXP', z(128, undefined, 'single')), /OVERFLOW/);
  assert.throws(() => call('ABS', z(huge, huge)), /OVERFLOW/);
});

test('real exponentials preserve nonzero subnormals and detect rounding to zero in either format', () => {
  for (const [format, low, normal] of [['single', -149, -126], ['double', -1074, -1022]] as const) {
    const f = (x: number) => z(x, undefined, format);
    const least = 2 ** low;
    // e^(1/4) is between 1 and 1.5. Both values round to one unit.
    for (const offset of [0, 1 / 4])
      assert.deepEqual(call('EXP', f(Math.log(least) + offset)), f(least));
    assert.deepEqual(call('EXPT', f(2), f(low)), f(least));
    assert.deepEqual(call('EXPT', f(2), f(low + 1 / 4)), f(least));
    assert.throws(() => call('EXPT', f(2), f(low - 1)), /UNDERFLOW/);
    assert.throws(() => call('EXP', f(Math.log(least) - 1)), /UNDERFLOW/);
    const { real } = call('EXP', f(normal * Math.LN2 - 1));
    assert.ok(isFloat(real) && real.format === format && real.value > 0 && real.value < 2 ** normal);
  }
});

test('normalization preserves finite logarithms, phases and square roots', () => {
  const wide = 1n << 4096n;
  assert.deepEqual(call('LOG', exact(wide)), z(4096 * Math.LN2, undefined, 'single'));
  assert.deepEqual(call('LOG', { real: [1n, wide] }), z(-4096 * Math.LN2, undefined, 'single'));
  assert.deepEqual(call('PHASE', exact(wide, wide)), z(Math.PI / 4, undefined, 'single'));
  assert.deepEqual(call('EXPT', exact(wide), { real: [1n, 4096n] }), z(2, undefined, 'single'));
  assert.deepEqual(call('EXPT', { real: [1n, wide] }, { real: [1n, 4096n] }), z(0.5, undefined, 'single'));
  const residual = pair(call('LOG', z(0.6, 0.8)))[0];
  // The two binary64 literals lie just outside the unit circle.
  assert.ok(residual > 0 && residual < Number.EPSILON);
  // At these arguments the radius exceeds MAX_VALUE by 2^(1/4).
  // Both coordinates are smaller by a factor of sqrt(2), so they fit.
  const angle = Math.PI / 4, limit = Math.log(huge) + Math.LN2 / 4;
  for (const [op, input] of [
    ['EXP', z(limit, angle)], ['SIN', z(angle, limit + Math.LN2)],
    ['COSH', z(limit + Math.LN2, angle)],
  ] as const) {
    const fields = pair(call(op, input));
    assert.ok(fields.every(x => x > huge / Math.SQRT2 && x <= huge));
  }
  for (const x of [huge, tiny]) {
    const [r, i] = pair(call('SQRT', z(x, x)));
    assert.ok(r > i && i > 0);
    const [a, b] = pair(call('SIGNUM', z(x, x)));
    assert.equal(a, b);
    assert.equal(a, 1 / Math.SQRT2);
    const [length, angle] = pair(call('LOG', z(x, x)));
    assert.equal(length, Math.log(x) + Math.LN2 / 2);
    assert.equal(angle, Math.PI / 4);
    const [u, v] = pair(call('ACOSH', z(x, x)));
    assert.ok(u > 0 && v > 0);
  }
  assert.deepEqual(call('TAN', z(0, 1024)), z(0, 1));
  assert.deepEqual(call('TANH', z(-1024, -0)), z(-1, -0));
});

test('rational distances from ±1 and exponents beyond binary64 survive inverse functions', () => {
  // The largest denominator here is chosen so that 1 ± δ both round to one
  // in binary64, but sqrt(2δ) is a normal single with an exact power of two.
  const d = 1n << 61n, distance = 2 ** -30;
  const single = (x: number, y?: number) => z(x, y, 'single');
  for (const s of [1, -1]) {
    const inside = { real: [BigInt(s) * (d - 1n), d] as const };
    const outside = { real: [BigInt(s) * (d + 1n), d] as const };
    assert.deepEqual(call('ATANH', inside), single(s * 31 * Math.LN2));
    assert.deepEqual(call('ATANH', outside), single(s * 31 * Math.LN2, s * Math.PI / 2));
    assert.deepEqual(call('ACOS', inside), single(s > 0 ? distance : Math.PI));
    assert.deepEqual(call('ASIN', outside), single(s * Math.PI / 2, -s * distance));
    assert.deepEqual(call('ACOSH', outside), single(distance, s > 0 ? undefined : Math.PI));
  }
  // The first power of two above the finite binary64 range.
  const wide = 1n << 1024n, large = 1025 * Math.LN2;
  assert.deepEqual(call('ACOSH', exact(wide)), single(large));
  assert.deepEqual(call('ASINH', exact(-wide)), single(-large));
  assert.deepEqual(call('ACOS', exact(-wide)), single(Math.PI, -large));
  assert.deepEqual(call('ACOSH', exact(wide, wide)), single(large + Math.LN2 / 2, Math.PI / 4));
  assert.deepEqual(call('ATANH', exact(0n, wide)), single(0, Math.PI / 2));
});
