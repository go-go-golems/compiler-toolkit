// Every operation on ranges, for every pair of a sample of ranges of 4 bits and every pair of numbers in them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ONE, TWO, anything, below, between, constantOf, exactly, has, join, learn, meet, narrow, range, sameRange, signExtend, square, textRange, widen, within, zeroExtend } from '../src/range.ts';
import type { Range } from '../src/range.ts';
import { SCALARS } from '../src/words.ts';

const W = 4, ALL = 2 ** W, HALF = ALL / 2, S = (n: number) => (n >= HALF ? n - ALL : n), U = (n: number) => ((n % ALL) + ALL) % ALL;

/** different ranges, from bounds, signs and steps */
const RANGES: Range[] = [];
for (let lo = 0; lo < ALL; lo++)
  for (let hi = lo; hi < ALL; hi++)
    for (const step of [1, 2, 3, 4])
      for (const [a, b] of [[-HALF, HALF - 1], [-HALF, -1], [0, HALF - 1], [-2, 2], [-1, HALF - 1]])
        if ((hi - lo) % step === 0) {
          const r = range(W, BigInt(lo), BigInt(hi), BigInt(a), BigInt(b), BigInt(step));
          if (r && !RANGES.some(x => sameRange(x, r))) RANGES.push(r);
        }
const members = new Map(RANGES.map(r => [r, Array.from({ length: ALL }, (_, n) => n).filter(n => has(r, n))]));
const SOME = RANGES.filter((_, i) => i % 3 === 0);

const one: Record<string, (a: number) => number> = {
  eqz: a => +(a === 0),
  clz: a => W - (a ? a.toString(2).length : 0),
  ctz: a => (a ? a.toString(2).length - 1 - a.toString(2).lastIndexOf('1') : W),
  popcnt: a => a.toString(2).split('1').length - 1,
};
/** null: the instruction traps */
const two: Record<string, (a: number, b: number) => number | null> = {
  add: (a, b) => U(a + b), sub: (a, b) => U(a - b), mul: (a, b) => U(a * b),
  div_u: (a, b) => (b ? Math.trunc(a / b) : null),
  div_s: (a, b) => (b && !(S(a) === -HALF && S(b) === -1) ? U(Math.trunc(S(a) / S(b))) : null),
  rem_u: (a, b) => (b ? a % b : null), rem_s: (a, b) => (b ? U(S(a) % S(b)) : null),
  and: (a, b) => a & b, or: (a, b) => a | b, xor: (a, b) => a ^ b,
  shl: (a, b) => U(a << b % W), shr_u: (a, b) => a >> b % W, shr_s: (a, b) => U(S(a) >> b % W),
  rotl: (a, b) => U((a << b % W) | (a >> (W - (b % W)))), rotr: (a, b) => U((a >> b % W) | (a << (W - (b % W)))),
  eq: (a, b) => +(a === b), ne: (a, b) => +(a !== b),
  lt_u: (a, b) => +(a < b), le_u: (a, b) => +(a <= b), gt_u: (a, b) => +(a > b), ge_u: (a, b) => +(a >= b),
  lt_s: (a, b) => +(S(a) < S(b)), le_s: (a, b) => +(S(a) <= S(b)), gt_s: (a, b) => +(S(a) > S(b)), ge_s: (a, b) => +(S(a) >= S(b)),
};

test('no range is empty, and each says what it holds', () => {
  assert.ok(RANGES.length > 150);
  for (const [r, m] of members) assert.ok(m.length, textRange(r));
});

test('every integer instruction has a function here, but for those that only change the width', () => {
  const names = [...SCALARS].filter(([name, { params }]) => name.startsWith('i32.') && params[0] === 'i32').map(([name, { params }]) => [name.slice(4), params.length]);
  assert.deepEqual(names.filter(([, n]) => n === 2).map(([name]) => name).sort(), Object.keys(TWO).sort());
  assert.deepEqual(names.filter(([name, n]) => n === 1 && !/^extend/.test(name as string)).map(([name]) => name).sort(), Object.keys(ONE).sort());
});

test('one argument: every result is in the range that comes out', () => {
  assert.deepEqual(Object.keys(one).sort(), Object.keys(ONE).sort());
  for (const [r, m] of members) {
    for (const [name, f] of Object.entries(one)) for (const x of m) assert.ok(has(ONE[name](W, r), f(x)), `${name} ${textRange(r)}: ${x}`);
    for (const x of m) {
      assert.ok(has(square(W, r), U(x * x)), `${textRange(r)} squared: ${x}`);
      for (const k of [1, 2, 3]) assert.ok(has(narrow(r, k), x % 2 ** k));
      assert.ok(has(zeroExtend(r, 8), x) && has(signExtend(r, 8), S(x)), `${textRange(r)}: ${x}`);
    }
  }
});

test('two arguments: every result is in the range that comes out, and a comparison teaches nothing false', () => {
  assert.deepEqual(Object.keys(two).sort(), Object.keys(TWO).sort());
  for (const a of SOME)
    for (const b of SOME) {
      const both = join(a, b), common = meet(a, b), wide = widen(a, b, [0n, 3n, 7n, -8n]), [A, B] = [members.get(a)!, members.get(b)!];
      for (const x of [...A, ...B]) if (!has(both, x) || !has(wide, x)) assert.fail(`${textRange(a)} with ${textRange(b)}: ${x}`);
      for (const x of A) if (B.includes(x) && !(common && has(common, x))) assert.fail(`${textRange(a)} and ${textRange(b)}: ${x}`);
      for (const [name, f] of Object.entries(two)) {
        const r = TWO[name](W, a, b), compares = r.width === 32, learnt = compares ? [learn(name, a, b, false), learn(name, a, b, true)] : [];
        for (const x of A)
          for (const y of B) {
            const z = f(x, y);
            if (z === null) continue;
            if (!has(r, z)) assert.fail(`${name} ${textRange(a)}, ${textRange(b)} is not ${textRange(r)}: ${x}, ${y} gives ${z}`);
            const l = learnt[z];
            if (compares && !(l && has(l[0], x) && has(l[1], y))) assert.fail(`${name} ${textRange(a)}, ${textRange(b)} is ${z} for ${x}, ${y}`);
          }
      }
    }
});

test('ranges at 32 and 64 bits', () => {
  const byte = between(32, 0, 255);
  assert.equal(textRange(TWO.add(32, TWO.mul(32, byte, exactly(32, 4)), exactly(32, 8))), '8..1028 step 4');
  assert.equal(textRange(TWO.sub(32, byte, exactly(32, 1))), '-1..254');
  assert.equal(textRange(TWO.and(32, anything(32), exactly(32, -16))), '-2147483648..2147483632 step 16');
  assert.equal(textRange(TWO.shr_s(64, between(64, -1000, 1000), exactly(64, 3))), '-125..125');
  assert.ok(within(byte, 0, 255) && !within(byte, 0, 254) && below(byte, 256) && !below(between(32, -1, 5), 256));
  assert.deepEqual([constantOf(exactly(32, -1)), constantOf(exactly(64, -1)), constantOf(byte)], [-1, -1n, undefined]);
  assert.throws(() => between(32, 5, 4), RangeError);
});
