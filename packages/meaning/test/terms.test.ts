// Terms and the solver against brute force: random formulas of few bits, built once through the constructors, which
// apply their algebra, and once as a function of the inputs, which does not; then every input is tried.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Terms, evaluate, isC, show, under } from '../src/term.ts';
import type { BinOp, Term } from '../src/term.ts';
import { decide, solve } from '../src/solve.ts';
import { random } from '../src/compare.ts';

type Env = bigint[];
type Made = [Term, (at: Env) => bigint];
const OPS: BinOp[] = ['add', 'sub', 'mul', 'udiv', 'urem', 'and', 'or', 'xor', 'shl', 'lshr', 'ashr'];
const U = (w: number, n: bigint) => BigInt.asUintN(w, n), S = (w: number, n: bigint) => BigInt.asIntN(w, n);

function plain(op: BinOp, w: number, x: bigint, y: bigint): bigint {
  const n = Number(y);
  switch (op) {
    case 'add': return x + y;
    case 'sub': return x - y;
    case 'mul': return x * y;
    case 'udiv': return y ? x / y : -1n;
    case 'urem': return y ? x % y : x;
    case 'and': return x & y;
    case 'or': return x | y;
    case 'xor': return x ^ y;
    case 'shl': return n >= w ? 0n : x << y;
    case 'lshr': return n >= w ? 0n : x >> y;
    case 'ashr': return S(w, x) >> BigInt(Math.min(n, w - 1));
  }
}

/** random formulas over inputs `xs` */
function maker(T: Terms, xs: Term[], pick: (n: number) => number) {
  const fit = ([t, f]: Made, w: number): Made =>
    t.width === w ? [t, f] : t.width > w ? [T.extract(t, 0, w), v => U(w, f(v))] : [T.zext(t, w), f];
  const value = (depth: number, w: number): Made => {
    const k = depth ? pick(12) : 0, part = () => 1 + pick(w - 1);
    if (k === 0) {
      const i = pick(xs.length + 1);
      if (i < xs.length) return fit([xs[i], v => v[i]], w);
      const c = BigInt(pick(2 ** w));
      return [T.const(w, c), () => c];
    }
    if (k < 6) {
      const op = OPS[pick(OPS.length)], [a, f] = value(depth - 1, w), [b, g] = value(depth - 1, w);
      return [T.bin(op, a, b), v => U(w, plain(op, w, f(v), g(v)))];
    }
    if (k === 6) {
      const [c, h] = condition(depth - 1), [a, f] = value(depth - 1, w), [b, g] = value(depth - 1, w);
      return [T.ite(c, a, b), v => (h(v) ? f(v) : g(v))];
    }
    if (k === 7 && w > 1) {
      const low = part(), [a, f] = value(depth - 1, w - low), [b, g] = value(depth - 1, low);
      return [T.concat(a, b), v => (f(v) << BigInt(low)) | g(v)];
    }
    if (k === 8) {
      const at = pick(3), [a, f] = value(depth - 1, at + w + pick(3));
      return [T.extract(a, at, w), v => U(w, f(v) >> BigInt(at))];
    }
    if (k === 9 && w > 1) {
      const low = part(), [a, f] = value(depth - 1, low), signed = pick(2);
      return [signed ? T.sext(a, w) : T.zext(a, w), v => U(w, signed ? S(low, f(v)) : f(v))];
    }
    if (k === 10) {
      const [a, f] = value(depth - 1, w), op = (['clz', 'ctz', 'popcnt'] as const)[pick(3)];
      const count = (bits: string) => (op === 'popcnt' ? bits.split('1').length - 1 : `${op === 'clz' ? bits : [...bits].reverse().join('')}1`.indexOf('1'));
      return [T.count(op, a), v => U(w, BigInt(count(f(v).toString(2).padStart(w, '0'))))];
    }
    const [c, h] = condition(depth - 1);
    return [T.zext(c, w), h];
  };
  const condition = (depth: number): Made => {
    const w = 1 + pick(6), [a, f] = value(depth, w), [b, g] = value(depth, w), is = (c: boolean) => (c ? 1n : 0n);
    switch (pick(5)) {
      case 0: return [T.eq(a, b), v => is(f(v) === g(v))];
      case 1: return [T.ult(a, b), v => is(f(v) < g(v))];
      case 2: return [T.slt(a, b), v => is(S(w, f(v)) < S(w, g(v)))];
      case 3: return [T.not(T.eq(a, b)), v => is(f(v) !== g(v))];
      default: return [T.truth(a), v => is(f(v) !== 0n)];
    }
  };
  return { value, condition };
}

test('algebra keeps every value, bounds hold, and the solver decides as brute force does', () => {
  const pick = random(12345);
  let possible = 0, impossible = 0;
  for (let round = 0; round < 1500; round++) {
    const T = new Terms(), w = 1 + pick(5), n = 1 + pick(2), xs = Array.from({ length: n }, (_, i) => T.input(w, `x${i}`));
    const { value, condition } = maker(T, xs, pick), [t, f] = value(4, 1 + pick(8)), [c, h] = condition(3);
    const terms = under([t, c]);
    let any = false;
    for (let i = 0; i < 2 ** (w * n); i++) {
      const v = xs.map((_, k) => BigInt((i >> (k * w)) % 2 ** w)), at = evaluate(terms, x => v[xs.indexOf(x)]);
      if (at.get(t) !== f(v)) assert.fail(`${show(t)} for ${v}`);
      if (at.get(c) !== h(v)) assert.fail(`${show(c)} for ${v}`);
      for (const u of terms) if (at.get(u)! < u.min || at.get(u)! > u.max) assert.fail(`${show(u)} is not from ${u.min} to ${u.max} for ${v}`);
      any ||= h(v) === 1n;
    }
    // at once, and by cases as early as possible
    for (const { found, inputs } of [solve([c]), decide(T, c, { short: 0 })]) {
      assert.equal(found, any, show(c));
      if (found) assert.equal(evaluate(under([c]), x => inputs.get(x) ?? 0n).get(c), 1n);
    }
    any ? possible++ : impossible++;
  }
  assert.ok(possible > 300 && impossible > 300, 'both answers came up often');
});

test('a product that is a division is one: every multiplier and every shift for numbers of 4 bits', () => {
  let divisions = 0;
  for (const widen of ['zext', 'sext'] as const)
    for (let m = 1; m < 256; m++)
      for (let at = 1; at < 9; at++) {
        const T = new Terms(), x = T.input(4, 'x'), t = T.extract(T.bin('mul', T[widen](x, 9), T.const(9, m)), at, 9 - at), terms = under([t]);
        if (terms.some(u => u.op === 'udiv')) divisions++;
        for (let n = 0n; n < 16n; n++)
          assert.equal(evaluate(terms, () => n).get(t), U(9 - at, U(9, (widen === 'sext' ? S(4, n) : n) * BigInt(m)) >> BigInt(at)), `${n} * ${m} >> ${at}`);
      }
  assert.ok(divisions > 50, `${divisions} divisions`);
  // with a multiplier of one bit too many, 2^32 + 613566757 for 7, the sum is taken apart
  const T = new Terms(), x = T.input(32, 'x'), wide = T.zext(x, 64), high = T.zext(T.extract(T.bin('mul', wide, T.const(64, 613566757)), 32, 32), 64);
  assert.equal(T.extract(T.bin('add', wide, high), 3, 32), T.bin('udiv', x, T.const(32, 7)));
});

test('what is equal by algebra is one object', () => {
  const T = new Terms(), x = T.input(32, 'x'), y = T.input(32, 'y'), k = (n: number) => T.const(32, n);
  assert.equal(T.bin('add', T.bin('add', x, k(3)), k(-3)), x);
  assert.equal(T.bin('add', x, y), T.bin('add', y, x));
  assert.equal(T.bin('mul', x, k(8)), T.bin('shl', x, k(3)));
  assert.equal(T.bin('mul', x, k(-1)), T.neg(x));
  assert.equal(T.bin('urem', x, k(16)), T.bin('and', x, k(15)));
  assert.equal(T.not(T.not(T.ult(x, y))), T.ult(x, y));
  // sums of products: (x + y)² - (x - y)² = 4xy, and ~x = -1 - x
  const mul = (p: Term, q: Term) => T.bin('mul', p, q), sum = T.bin('add', x, y), difference = T.bin('sub', x, y);
  assert.equal(T.bin('sub', mul(sum, sum), mul(difference, difference)), mul(T.bin('shl', x, k(2)), y));
  assert.equal(T.bin('xor', x, k(-1)), T.bin('sub', k(-1), x));
  assert.equal(T.extract(mul(sum, y), 0, 8), T.extract(T.bin('add', mul(y, y), mul(x, y)), 0, 8));
  assert.equal(T.ult(T.bin('and', x, k(7)), k(8)), T.yes);
  // four bytes put together again
  const byte = (i: number) => T.bin('shl', T.zext(T.extract(x, 8 * i, 8), 32), k(8 * i));
  assert.equal([1, 2, 3].reduce((r, i) => T.bin('or', r, byte(i)), byte(0)), x);
  assert.ok(isC(T.bin('sub', x, x)));
});

test('the solver proves what algebra does not see, at 32 and 64 bits, and gives up at its limit', () => {
  const T = new Terms();
  for (const w of [32, 64]) {
    const x = T.input(w, `x${w}`), y = T.input(w, `y${w}`);
    // x + y = (x ^ y) + 2 (x & y)
    const sum = T.bin('add', T.bin('xor', x, y), T.bin('shl', T.bin('and', x, y), T.const(w, 1)));
    assert.equal(solve([T.not(T.eq(T.bin('add', x, y), sum))]).found, false);
    const { found, inputs } = solve([T.eq(T.bin('mul', x, x), T.const(w, 49)), T.ult(x, T.const(w, 100))]);
    assert.deepEqual([found, inputs.get(x)], [true, 7n]);
  }
  // the high half of one product: algebra does not see that (x | y) + (x & y) is x + y, and then it is a long way
  const x = T.input(32, 'x'), y = T.input(32, 'y'), wide = (t: Term) => T.zext(t, 64), mul = (p: Term, q: Term) => T.bin('mul', p, q);
  const high = (t: Term) => T.extract(t, 32, 32), sum = T.bin('add', T.bin('or', x, y), T.bin('and', x, y));
  const same = T.eq(high(mul(wide(sum), wide(y))), high(mul(wide(T.bin('add', x, y)), wide(y))));
  const { found, conflicts } = solve([T.not(same)], { conflicts: 300 });
  assert.deepEqual([found, conflicts], [null, 300]);
});
