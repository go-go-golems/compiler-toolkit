import assert from 'node:assert/strict';
import { test } from 'node:test';
import { integerField, realField } from '../src/world/format-numbers.ts';

test('decimal scale, width, round-to-even, exponent carry and signed zero preserve the real domain', () => {
  const fixed = (value: number, ...p: bigint[]) => realField({ value, format: 'double' }, 'F', p, false, false, 'single');
  assert.equal(fixed(0.125, 3n, 2n), '.12');
  assert.equal(fixed(-0), '-0.0');
  assert.equal(fixed(-0, 3n), '-.0');
  assert.equal(fixed(0.125, 4n), '.125');
  assert.equal(fixed(0.0625, 3n), '.06');
  assert.equal(fixed(9.9999, 3n), '10.');
  assert.equal(fixed(123.25, 9n, 3n, -1n), '   12.325');
  assert.equal(realField([99999n, 10000n], 'E', [undefined, 2n], false, true, 'single'), '+1.00e+1');
  assert.equal(realField([7n, 8n], 'F', [undefined, 2n], false, false, 'single'), '0.88');
  assert.equal(realField([7n, 8n], '$', [2n, 3n, 9n, '*'], true, true, 'single'), '+**000.88');
  assert.equal(integerField(-1000000000000000000n, 'R', [], true, false), 'negative one quintillionth');
  assert.throws(() => integerField(2n, 'D', [1n << 100n], false, false), /string length limit/);
});

test('decimal output round-trips across binary powers, including subnormals and endpoints', () => {
  for (const format of ['single', 'double'] as const) {
    const single = format === 'single';
    const values = [0, -0, 1, -1, 0.1, 1 / 3, -3.14159, 1e-4, 1e8, 2 ** (single ? -149 : -1074),
      2 ** (single ? -126 : -1022), single ? (2 - 2 ** -23) * 2 ** 127 : Number.MAX_VALUE];
    for (const input of values) for (const code of ['E', 'F']) {
      const value = single ? Math.fround(input) : input;
      const result = realField({ value, format }, code, [], false, false, format);
      assert.equal(single ? Math.fround(Number(result)) : Number(result), value, result);
    }
  }
});

test('narrow fields retain a digit and distinguish explicit precision from an omitted one', () => {
  const field = (value: number, code: string, width: bigint, d?: bigint, overflow?: string) =>
    realField({ value, format: 'single' }, code, [width, d, undefined, overflow], false, false, 'single');
  assert.equal(field(0.01, 'F', 0n), '.0');
  assert.equal(field(0.01, 'F', 0n, 0n), '0.');
  assert.equal(field(-0.01, 'F', 1n), '-.0');
  assert.equal(field(0.01, 'F', 1n, 0n, '*'), '*');
  assert.equal(field(1, 'F', 2n), '1.');
  assert.equal(field(1, 'F', 3n), '1.0');
  assert.equal(field(1, 'E', 6n), '1.0e+0');
});

test('exponential carries preserve the requested scale and use the final exponent width', () => {
  const field = (coefficient: bigint, divisor: bigint, ...p: (bigint | string | undefined)[]) =>
    realField([coefficient, divisor], 'E', p, false, false, 'single');
  assert.equal(field(991n, 100n, 6n), '9.9e+0');
  assert.equal(field(99999n, 10000n, 5n), '1.e+1');
  assert.equal(field(99999n, 10000n, 6n), '1.0e+1');
  assert.equal(field(99999n, 10000n, 7n), ' 1.0e+1');
  assert.equal(field(-99999n, 10000n, 7n), '-1.0e+1');
  for (const [k, d, w, expected] of [
    [-1n, 2n, 7n, '0.01e+3'], [0n, 1n, 6n, '0.1e+2'],
    [1n, 1n, 6n, '1.0e+1'], [2n, 2n, 7n, '10.0e+0'],
  ] as const) {
    for (const precision of [d, undefined])
      assert.equal(field(99999n, 10000n, w, precision, undefined, k), expected);
  }
  assert.equal(field(99999n, 10000n, 5n, undefined, undefined, 0n), '.1e+2');
  assert.equal(field(99999n, 10000n, 6n, undefined, undefined, -1n), '.01e+3');
  assert.equal(field(99999n, 10000n, 5n, undefined, undefined, -1n, '*'), '*****');
  assert.equal(field(9999900000n, 1n, 6n), '1.e+10');
  assert.equal(field(9999900000n, 1n, 7n), '1.0e+10');
  assert.equal(field(99999n, 10n ** 14n, 6n), '1.0e-9');
  assert.equal(field(99999n, 10n ** 14n, 7n), ' 1.0e-9');
  for (const precision of [undefined, 1n])
    assert.equal(field(9999900000n, 1n, 6n, precision, 1n, 1n, '*'), '******');
  assert.equal(realField([9999900000n, 1n], 'G', [7n, 1n], false, false, 'single'), '1.0e+10');
});
