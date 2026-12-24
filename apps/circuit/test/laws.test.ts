// laws.test.ts — the text of a device's law: what it means, in both
// syntaxes, and what is refused. The numbers that come out are the
// business of slopes.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as ck from '../src/index.ts';
import type { Expr, Law } from '../src/index.ts';
import { SCHEME } from './laws-scheme.ts';

/** a law without its positions in the text */
const bare = (x: unknown) =>
  JSON.parse(JSON.stringify(x, (k, v) => (k === 'at' ? undefined : v)));

/** the formula of the main current, as nested lists */
const tree = (law: Law) => {
  const list = (e: Expr): unknown =>
    e.is === 'number'
      ? e.value
      : e.is === 'name'
        ? e.name
        : [e.f, ...e.args.map(list)];
  const main = law.items.find((it) => it.is === 'current')!;
  return JSON.stringify(list(main.value)).replaceAll('"', '');
};

const infix = (value: string, more = '') =>
  `device M "m" (d, s, g) {
  param k "a number"
  ${more}
  I(d, s) = ${value}
}`;
const scheme = (value: string, more = '') =>
  `(device M "m" (d s g)
  (param k "a number")
  ${more}
  (current d s ${value}))`;

test('a formula means what it means on paper', () => {
  for (const [text, want] of [
    ['k - 2 - 3', '[-,[-,k,2],3]'],
    ['k + 2 * 3', '[+,k,[*,2,3]]'],
    ['k / 2 * 3', '[*,[/,k,2],3]'],
    ['-k^2', '[-,[^,k,2]]'],
    ['k^-1', '[^,k,[-,1]]'],
    ['k^2^3', '[^,k,[^,2,3]]'],
    ['2 * -k', '[*,2,[-,k]]'],
    ['(k + 1) * .5e1', '[*,[+,k,1],5]'],
    ['if k < 1 then 2 else 3 + k', '[if,[<,k,1],2,[+,3,k]]'],
    ['1 + (if k <= 1 then 2 else 3)', '[+,1,[if,[<=,k,1],2,3]]'],
    // the end of a line is not the end of a formula
    ['k\n    * exp(V(g, s))\n    + 1', '[+,[*,k,[exp,[V,g,s]]],1]'],
  ])
    assert.equal(tree(ck.parseLaws(infix(text))[0]), want, text);
});

test('a list works from the left', () => {
  for (const [text, want] of [
    ['(- k 2 3)', '[-,[-,k,2],3]'],
    ['(* k 2 (+ 1 2 3))', '[*,[*,k,2],[+,[+,1,2],3]]'],
    ['(- k)', '[-,k]'],
    ['(+ k -1.5)', '[+,k,[-,1.5]]'],
    ['(expt k 2)', '[^,k,2]'],
    ['(if (<= k 1) 2 3) ; why\n', '[if,[<=,k,1],2,3]'],
  ])
    assert.equal(tree(ck.parseLaws(scheme(text))[0]), want, text);
});

test('the four devices are the same in both syntaxes', () => {
  const laws = ck.parseLaws(SCHEME);
  assert.deepEqual(laws.map((l) => l.kind), Object.keys(ck.LAWS));
  for (const law of laws)
    assert.deepEqual(bare(law), bare(ck.LAWS[law.kind]), law.kind);
});

/** formulas that nobody would write */
function random(seed: number): Expr {
  let s = seed;
  const r = (n: number) =>
    ((s = (Math.imul(s, 1664525) + 1013904223) | 0) >>> 8) % n;
  const at = { line: 1, col: 1 };
  const call = (f: string, ...args: Expr[]): Expr => ({
    is: 'call', f, args, at,
  });
  const make = (depth: number): Expr => {
    const x = () => make(depth - 1);
    if (!depth || !r(5))
      return [
        (): Expr => ({ is: 'number', value: r(1000) / 8, at }),
        (): Expr => ({ is: 'number', value: 10 ** (r(60) - 30), at }),
        (): Expr => ({ is: 'name', name: 'k', at }),
        (): Expr =>
          call(
            'V',
            { is: 'name', name: 'g', at },
            { is: 'name', name: 'ds'[r(2)], at }
          ),
      ][r(4)]();
    const f = ['+', '-', '*', '/', '^', 'neg', 'if', 'pos', 'exp'][r(9)];
    if (f === 'neg') return call('-', x());
    if (f === '^')
      return call('^', x(), { is: 'number', value: r(9), at });
    if (f === 'if') return call('if', call(['<', '<='][r(2)], x(), x()), x(), x());
    return f.length > 1 ? call(f, x()) : call(f, x(), x());
  };
  return call('+', { is: 'name', name: 'k', at }, make(5));
}

test('a law and its text say the same, in both syntaxes', () => {
  const laws = Object.values(ck.LAWS);
  const [plain] = ck.parseLaws(infix('k'));
  for (let seed = 1; seed <= 400; seed++) {
    const at = { line: 1, col: 1 };
    laws.push({
      ...plain,
      items: [
        { is: 'current', from: 'd', to: 's', value: random(seed), at },
      ],
    });
  }
  for (const law of laws)
    for (const syntax of ['infix', 'scheme'] as const) {
      const text = ck.printLaw(law, syntax);
      const [again] = ck.parseLaws(text);
      // whether `exp` meets a voltage decides about the steps, and
      // the made-up laws did not ask
      assert.deepEqual(
        bare({ ...again, steps: law.steps }),
        bare(law),
        text
      );
    }
});

test('a text says by itself which syntax it is', () => {
  const both = [infix('k'), scheme('k')];
  for (const text of both) {
    assert.equal(tree(ck.parseLaws(text)[0]), 'k');
    assert.equal(tree(ck.parseLaws(`\n  ${text}`)[0]), 'k');
  }
  assert.equal(tree(ck.parseLaws(`# (a note)\n${both[0]}`)[0]), 'k');
  assert.equal(tree(ck.parseLaws(`; a note\n${both[1]}`)[0]), 'k');
  // and quickly, whatever a comment holds
  const long = `${'#'.repeat(5000)}\n${both[0]}`;
  assert.equal(tree(ck.parseLaws(long)[0]), 'k');
});

test('steps follow from the law, unless it says so', () => {
  const steps = (text: string) => ck.parseLaws(text)[0].steps;
  assert.equal(steps(infix('k * V(g, s)')), 'full');
  assert.equal(steps(infix('exp(k) * V(g, s)')), 'full');
  assert.equal(steps(infix('k * exp(V(g, s))')), 'junction');
  // through a value and a function too
  const more = 'x = V(g, s) / 2\n  f(y) = exp(y)';
  assert.equal(steps(infix('k * f(x)', more)), 'junction');
  assert.equal(steps(infix('k * f(1) * x', more)), 'full');
  assert.equal(steps(infix('k * exp(V(g, s))', 'steps full')), 'full');
  assert.deepEqual(
    Object.values(ck.LAWS).map((l) => l.steps),
    ['junction', 'junction', 'plate', 'plate']
  );
});

test('what a law gets wrong is refused where it stands', () => {
  // [the infix formula, the same as a list, column in each, why],
  // on line 4 of both texts
  for (const [a, b, colA, colB, why] of [
    ['k + q', '(+ k q)', 17, 21, '`q` is not defined here'],
    ['k * foo(1)', '(* k (foo 1))', 17, 22, 'there is no function `foo`'],
    ['k * exp(1, 2)', '(* k (exp 1 2))', 17, 22, '`exp` takes one argument, not 2'],
    ['k(1)', '(k 1)', 13, 17, '`k` is not a function'],
    ['k * pos', '(* k pos)', 17, 21, '`pos` is not defined here'],
    ['k * V(g, x)', '(* k (V g x))', 22, 26, 'V needs two of the ends d, s, g'],
    ['k * V(g, g)', '(* k (V g g))', 17, 22, 'V needs two different ends'],
    ['2^V(g, s) * k', '(* (expt 2 (V g s)) k)', 15, 28, 'an exponent cannot depend on a voltage'],
    ['k * (k < 1)', '(* k (< k 1))', 20, 22, 'this is a comparison, and a number is needed'],
    ['if k then 1 else 2', '(if k 1 2)', 16, 20, 'a choice needs a comparison'],
    ['k < 1', '(< k 1)', 15, 17, 'this is a comparison, and a number is needed'],
    ['k * 1e999', '(* k 1e999)', 17, 21, '1e999 is too large'],
    ['1', '1', 0, 0, 'nothing uses `k`'],
  ] as [string, string, number, number, string][])
    for (const [text, col] of [
      [infix(a), colA],
      [scheme(b), colB],
    ] as [string, number][])
      assert.throws(
        () => ck.parseLaws(text),
        (e: any) => {
          assert.ok(e instanceof ck.LawError, String(e));
          assert.equal(e.message.replace(/^\d+:\d+: /, ''), why);
          if (col) assert.deepEqual([e.line, e.col], [4, col], text);
          assert.ok(e.message.startsWith(`${e.line}:${e.col}: `));
          return true;
        },
        text
      );
});

test('definitions are checked, used or not', () => {
  for (const [more, why] of [
    ['x = y\n  y = k', '3:7: `y` is not defined here'],
    ['x = k\n  x = k', '4:3: `x` is defined already'],
    ['k = 1', '3:3: `k` is defined already'],
    ['exp = k', '3:3: `exp` is a word of the language'],
    ['f(pi) = 1', '3:3: `pi` is a word of the language'],
    ['f(x, x) = x', '3:3: two arguments share a name'],
    ['f(x) = x + z', '3:14: `z` is not defined here'],
    ['f(x) = f(x)', '3:10: there is no function `f`'],
    ['f(x) = x\n  y = f', '4:7: `f` is a function: give it arguments'],
    ['f(x) = x\n  y = f(1, 2)', '4:7: `f` takes one argument, not 2'],
    ['I(s, d) = k', '3:3: there is no current from s to d: write I(d, s), I(g, s) or I(g, d)'],
    ['I(d, s) = k', '4:3: I(d, s) is there already'],
    ['steps small', '3:9: steps are junction, plate, full'],
    ['trials (1, 2, 3)', '3:10: a trial has two voltages'],
    ['trials 1', '3:10: expected `(`, found `1`'],
    ['x + 1', '3:5: expected `=`, found `+`'],
    ['x = $', '3:7: `$` has no meaning here'],
  ])
    assert.throws(() => ck.parseLaws(infix('k', more)), { message: why });
  const deep = Array.from({ length: 30 }, (_, i) =>
    i ? `f${i}(x) = f${i - 1}(x) + f${i - 1}(x)` : 'f0(x) = x'
  ).join('\n');
  assert.throws(() => ck.parseLaws(infix('k', deep)), {
    message: '1:8: M is too large with its functions written out',
  });
});

test('a text that is no device', () => {
  for (const [text, why] of [
    ['', '1:1: expected `device`, found the end of the text'],
    ['device M', '1:9: expected what it is, in quotes, found the end of the text'],
    ['device M "m" (d, s) {}', '1:14: a device has three ends: a, b and the control'],
    ['device M "m" (d, s, d) {}', '1:14: two ends share a name'],
    ['device M "m" (d, s, g) {}', '1:8: M has no current I(d, s)'],
    ['device M "m" (d, s, g) {\n  x = 1', '2:8: expected an item or `}`, found the end of the text'],
    ['(device M "m" (d s g)', '1:1: this list is not closed'],
    ['(devise M)', '1:2: expected `device`, found `devise`'],
    ['(device M "m" (d s g) (define x 1 2))', '1:35: expected one expression'],
    ['(device M "m" (d s g) (let x 1))', '1:24: there is no item `let`'],
    ['(device M "m" (d s g) (current d s (^ 1 2)))', '1:37: a power is written (expt x n)'],
    ['(device M "m" (d s g) (current d s (+ 1)))', '1:37: `+` needs more arguments'],
    ['(device M "m" (d s g) (current d s ()))', '1:36: a list starts with what to do'],
    ['(device M "m" (d s g) (steps))', '1:23: expected a name'],
    ['(device M "m" (d s g) (trials (0 a)))', '1:34: expected a number'],
    ['(device M "m" (d s g)))', '1:23: `)` closes nothing'],
  ])
    assert.throws(() => ck.parseLaws(text), { message: why }, text);
});

test('a law says what it needs, and its functions what they do', () => {
  const [law] = ck.parseLaws(infix('k'));
  assert.deepEqual(
    law.params.map(({ name, what }) => [name, what]),
    [['k', 'a number']]
  );
  assert.ok(Object.values(ck.FUNCTIONS).every((f) => f.what && f.args));
  // plain data: it crosses to a worker
  assert.deepEqual(structuredClone(law), law);
});
