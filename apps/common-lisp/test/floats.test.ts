import assert from 'node:assert/strict';
import test from 'node:test';
import { floatOperation } from '../src/world/floats.ts';
import { asFraction, isFloat, normalize, type FloatFormat, type FloatValue, type Fraction, type Real } from '../src/world/real.ts';

const formats = ['single', 'double'] as const;
const f = (value: number, format: FloatFormat = 'double'): FloatValue => ({ value, format });
const i = (n: number | bigint): Fraction => [BigInt(n), 1n];
const run = (op: string, ...args: Real[]) => floatOperation(op, args, kind => { throw Error(kind); });

test('FLOAT selects the prototype format and FLOAT-SIGN borrows its second operand magnitude and format', () => {
  assert.deepEqual(run('FLOAT', [1n, 10n]), [f(Math.fround(0.1), 'single')]);
  assert.deepEqual(run('FLOAT', [1n, 10n], f(1)), [f(0.1)]);
  assert.deepEqual(run('FLOAT', f(-0)), [f(-0)]);
  assert.deepEqual(run('FLOAT', f(-0), f(1, 'single')), [f(-0, 'single')]);
  assert.deepEqual(run('FLOAT-SIGN', f(-0)), [f(-1)]);
  assert.deepEqual(run('FLOAT-SIGN', f(-1), f(0, 'single')), [f(-0, 'single')]);
  assert.deepEqual(run('FLOAT-SIGN', f(0, 'single'), f(-2)), [f(2)]);
  assert.throws(() => run('FLOAT', f(Number.MAX_VALUE), f(0, 'single')), /OVERFLOW/);
  assert.throws(() => run('FLOAT', f(Number.MIN_VALUE), f(0, 'single')), /UNDERFLOW/);
});

test('both decode packets reconstruct zero, every subnormal width and the normal extremes', () => {
  for (const [format, p, low, high] of [['single', 24, -149, 104], ['double', 53, -1074, 971]] as const) {
    for (const sign of [-1, 1]) {
      const z = f(sign * 0, format);
      assert.deepEqual(run('FLOAT-PRECISION', z), [i(0)]);
      assert.deepEqual(run('DECODE-FLOAT', z), [f(0, format), i(0), f(sign, format)]);
      assert.deepEqual(run('INTEGER-DECODE-FLOAT', z), [i(0), i(0), i(sign)]);
      for (let width = 1; width <= p; width++) {
        for (const s of [2 ** (width - 1), 2 ** width - 1]) for (const e of width === p ? [low, high] : [low]) {
          const x = f(sign * s * 2 ** e, format);
          assert.deepEqual(run('FLOAT-RADIX', x), [i(2)]);
          assert.deepEqual(run('FLOAT-DIGITS', x), [i(p)]);
          assert.deepEqual(run('FLOAT-PRECISION', x), [i(width)]);
          const decoded = run('DECODE-FLOAT', x), exact = run('INTEGER-DECODE-FLOAT', x);
          assert.deepEqual(decoded, [f(s * 2 ** -width, format), i(e + width), f(sign, format)]);
          assert.deepEqual(exact, [i(s), i(e), i(sign)]);
          const magnitude = f(Math.abs(x.value), format);
          assert.deepEqual(run('SCALE-FLOAT', decoded[0], decoded[1]), [magnitude]);
          assert.deepEqual(run('SCALE-FLOAT', run('FLOAT', exact[0], x)[0], exact[1]), [magnitude]);
        }
      }
    }
  }
});

test('SCALE-FLOAT bounds bignum shifts and distinguishes tiny exact, inexact and rounded-normal results', () => {
  const huge = 1n << 128n;
  for (const format of formats) {
    const x = f(-1, format), z = f(-0, format);
    const low = format === 'single' ? -149 : -1074;
    const width = format === 'single' ? 24 : 53;
    assert.deepEqual(run('SCALE-FLOAT', z, i(-huge)), [z]);
    assert.throws(() => run('SCALE-FLOAT', x, i(huge)), /OVERFLOW/);
    assert.throws(() => run('SCALE-FLOAT', x, i(-huge)), /UNDERFLOW/);
    assert.deepEqual(run('SCALE-FLOAT', x, i(low)), [f(-(2 ** low), format)]);
    assert.throws(() => run('SCALE-FLOAT', f(3, format), i(low - 1)), /UNDERFLOW/);
    const top = f(2 ** width - 1, format);
    assert.deepEqual(run('SCALE-FLOAT', top, i(low - 1)), [f(2 ** (low + width - 1), format)]);
  }
});

test('RATIONALIZE round-trips both signs at power boundaries, including the least subnormal', () => {
  for (const [format, p, min, max] of [['single', 24, -126, 127], ['double', 53, -1022, 1023]] as const) {
    for (const sign of [-1, 1]) {
      const least = f(sign * 2 ** (min - p + 1), format);
      const d = 1n << BigInt(p - 1 - min);
      // Open right endpoint 3/(2*d). The smallest denominator of a reciprocal
      // below it is floor(2*d/3)+1. The same bound holds for every numerator.
      assert.deepEqual(run('RATIONALIZE', least), [[BigInt(sign), 2n * d / 3n + 1n]]);
      assert.deepEqual(run('RATIONAL', least), [[BigInt(sign), d]]);
      for (const e of [min - p + 1, min - 1, min, -1, 0, 1, p - 2, max]) {
        const unit = 2 ** (Math.max(e, min) - p + 1);
        for (const v of [2 ** e - unit, 2 ** e, 2 ** e + unit, (2 - 2 ** (1 - p)) * 2 ** max]) {
          if (!v) continue;
          const x = f(sign * v, format);
          for (const op of ['RATIONAL', 'RATIONALIZE'])
            assert.deepEqual(run('FLOAT', run(op, x)[0], x), [x]);
        }
      }
    }
  }
  assert.deepEqual(run('RATIONALIZE', f(0.1)), [[1n, 10n]]);
  assert.deepEqual(run('RATIONALIZE', f(-0)), [i(0)]);
  assert.deepEqual(run('RATIONALIZE', [-2n, 5n]), [[-2n, 5n]]);
});

test('the byte fraction grid recovers the simplest fraction in both precisions', () => {
  // Distinct fractions with positive byte denominators differ by at least
  // 1/255², larger than even a full single-precision spacing within [0,1].
  for (let d = 1n; d <= 255n; d++) for (let n = 0n; n <= d; n++) {
    const x = normalize(n, d);
    for (const format of formats) {
      const raw = Number(n) / Number(d);
      const rounded = f(format === 'single' ? Math.fround(raw) : raw, format);
      const [r] = run('RATIONALIZE', rounded);
      assert.ok(!isFloat(r) && r[0] === x[0] && r[1] === x[1], String(x));
    }
  }
});

test('all integral quotient rules agree with exact identities for signs, ties and adjacent rationals', () => {
  const rules = ['FLOOR', 'CEILING', 'TRUNCATE', 'ROUND'];
  const d = 1n << 100n;
  for (const mode of rules) for (const sign of [1n, -1n]) for (const divisorSign of [1n, -1n]) {
    for (const k of [2n, 3n]) for (const part of [0n, d / 2n - 1n, d / 2n, d / 2n + 1n, d - 1n]) {
      // Pick y with an odd denominator so q*y and x usually require reduction.
      const y: Fraction = [divisorSign * 5n, 3n];
      const x = normalize(sign * y[0] * (k * d + part), y[1] * d);
      const adjust = mode === 'ROUND' ? part * 2n > d || (part * 2n === d && k % 2n !== 0n)
        : part !== 0n && (mode === 'FLOOR' && sign < 0n || mode === 'CEILING' && sign > 0n);
      const q = sign * (adjust ? k + 1n : k);
      const r = normalize(x[0] * y[1] - q * y[0] * x[1], x[1] * y[1]);
      assert.deepEqual(run(mode, x, y), [i(q), r]);
      assert.deepEqual(run('F' + mode, x, y), [f(Number(q), 'single'), r]);
      if (mode === 'FLOOR') assert.deepEqual(run('MOD', x, y), [r]);
      if (mode === 'TRUNCATE') assert.deepEqual(run('REM', x, y), [r]);
    }
  }
});

test('floating quotient packets use the widest format and distinguish zero signs in the reference', () => {
  assert.deepEqual(run('ROUND', f(-2.5)), [i(-2), f(-0.5)]);
  assert.deepEqual(run('FFLOOR', f(-0), f(2)), [f(-0), f(0)]);
  assert.deepEqual(run('FROUND', f(-0), f(2)), [f(0), f(-0)]);
  assert.deepEqual(run('FTRUNCATE', f(0.5), f(-2)), [f(-0), f(0.5)]);
  assert.deepEqual(run('FCEILING', f(0.5), f(-2)), [f(-0), f(0.5)]);
  assert.deepEqual(run('REM', f(-0), f(2)), [f(-0)]);
  assert.deepEqual(run('MOD', f(-0), f(-2)), [f(0)]);
  assert.deepEqual(run('FROUND', f(7, 'single'), f(2)), [f(4), f(-1)]);
  assert.deepEqual(run('FROUND', i(7), f(-2, 'single')), [f(-4, 'single'), f(-1, 'single')]);
  assert.deepEqual(run('FLOOR', f(Number.MAX_VALUE), f(Number.MIN_VALUE))[0],
    i(asFraction(f(Number.MAX_VALUE))[0] << 1074n));
  for (const op of ['FLOOR', 'FFLOOR', 'CEILING', 'FCEILING', 'TRUNCATE', 'FTRUNCATE', 'ROUND', 'FROUND', 'MOD', 'REM'])
    assert.throws(() => run(op, i(1), f(-0)), /DIVISION-BY-ZERO/);
});
