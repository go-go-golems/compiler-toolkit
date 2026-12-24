// slopes.test.ts — the slopes of a law come from its formulas. Here
// they are compared with differences of the currents, which know
// nothing of calculus, and what is built for a small law is written
// out in full.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as ck from '../src/index.ts';
import type { Law } from '../src/index.ts';
import { NUMBERS } from '../src/laws/arith.ts';
import type { Arith } from '../src/laws/arith.ts';
import { flowsOf } from '../src/laws/derive.ts';
import { DEVICES } from './reference.ts';

type Values = Record<string, number>;
const at = (law: Law, v: Values, u: number, w: number) =>
  flowsOf(law, NUMBERS, (k) => v[k], u, w);

/** the largest miss of a slope against differences, as a part of it */
function miss(law: Law, v: Values, u: number, w: number, d = 1e-6) {
  // four points: the error of the difference falls with d^4
  const slope = (f: (x: number) => number) =>
    (8 * (f(d) - f(-d)) - (f(2 * d) - f(-2 * d))) / 12 / d;
  let worst = 0;
  at(law, v, u, w).forEach((flow, k) => {
    if (!flow) return;
    const size = Math.abs(flow[0]) + 1e-9;
    const by = [
      slope((x) => at(law, v, u + x, w)[k]![0]),
      slope((x) => at(law, v, u, w + x)[k]![0]),
    ];
    // every current has a trace of slope with its own voltage
    const trace = [[1e-12, -1e-12], [1e-12, 0], [0, 1e-12]][k];
    by.forEach((want, j) => {
      const got = (flow[j + 1] ?? 0) - trace[j];
      worst = Math.max(
        worst,
        Math.abs(got - want) / (Math.abs(want) + size)
      );
    });
  });
  return worst;
}

const law = (main: string, more = '') =>
  ck.parseLaws(`device M "m" (d, s, g) {
  param k "a number"
  ${more}
  I(d, s) = ${main} + 0 * k
}`)[0];

test('every operation and function has the slope of its value', () => {
  const x = 'V(g, s)';
  const y = 'V(g, d)';
  for (const f of [
    `${x} + ${y}`, `${x} - 2 * ${y}`, `-${x}`, `${x} * ${y}`,
    `${x} / ${y}`, `2 / ${y}`, `${x} / k`, `V(d, s) * ${x}`,
    `V(s, g) * V(s, d) + V(d, g)`, `${x}^2`, `${x}^3 * ${y}`,
    `${x}^-2`, `${x}^0 + ${y}^1`, `pos(${x})^k`, `pos(${x})^2.5`,
    `${x}^9`, `k^2 * ${x}`,
    `if ${x} < ${y} then ${x}^2 else 3 * ${y}`,
    `if ${x} <= 1 then 2 else ${y}`,
    ...Object.keys(ck.FUNCTIONS).map((g) => `${g}(${x} * ${y})`),
    ...Object.keys(ck.FUNCTIONS).map((g) => `${g}(${x} / 2 + ${y})^2`),
  ])
    for (const [u, w] of [[1.3, 0.7], [0.4, 2.1], [2.2, 1.9]]) {
      const off = miss(law(f), { k: 1.7 }, u, w, 1e-3);
      assert.ok(off < 1e-7, `${f} at ${u}, ${w}: ${off}`);
    }
});

test('and where a voltage is negative', () => {
  for (const f of [
    'V(g, s)^3', 'V(g, s)^-3', 'V(g, s)^9', 'abs(V(g, s))', 'pos(V(g, s))^2',
    'softplus(V(g, s))', 'level(V(g, s))', 'exp(V(g, s))',
  ]) {
    const off = miss(law(f), { k: 1 }, -1.3, 0, 1e-3);
    assert.ok(off < 1e-7, `${f}: ${off}`);
  }
  // odd powers keep their sign
  assert.equal(at(law('V(g, s)^3'), { k: 1 }, -2, 0)[0][0], -8);
});

test('a power has the value of a power', () => {
  // slopes that agree with a wrong value would pass the tests above
  for (let n = -9; n <= 9; n++)
    for (const x of [-2, 0.5, 3]) {
      const [[v]] = at(law(`V(g, s)^${n}`), { k: 1 }, x, 0);
      assert.ok(Math.abs(v / x ** n - 1) < 1e-14, `${x}^${n}: ${v}`);
    }
  for (const n of ['2.5', '-1.5', 'k']) {
    const [[v]] = at(law(`V(g, s)^${n}`), { k: 1.7 }, 3, 0);
    const want = 3 ** (n === 'k' ? 1.7 : Number(n));
    assert.ok(Math.abs(v / want - 1) < 1e-14, `3^${n}: ${v}`);
  }
});

test('large numbers do not overflow, small ones keep their digits', () => {
  const f = (name: string, u: number) =>
    at(law(`${name}(V(g, s))`), { k: 1 }, u, 0)[0];
  assert.deepEqual(f('softplus', 1e4).slice(0, 2), [1e4, 1 + 1e-12]);
  assert.deepEqual(f('softplus', -1e4).slice(0, 2), [0, 1e-12]);
  // 1 / sqrt(1 + x^2)^3, and not the difference of two halves
  const [v, slope] = f('level', 1e3);
  assert.ok(Math.abs(v - (1 - 5e-7)) < 1e-12);
  assert.ok(Math.abs((slope! - 1e-12) / 1e-9 - 1) < 2e-6);
});

test('the four devices, from closed to wide open', () => {
  let s = 1;
  const r = (lo: number, hi: number) =>
    lo
    + ((hi - lo) * ((s = (Math.imul(s, 1664525) + 1013904223) | 0) >>> 0))
      / 2 ** 32;
  const { npn: Q, jfet: J, triode: T, pentode: P } = DEVICES;
  for (const [kind, v, [a, b], [c, d]] of [
    ['Q', Q, [-3, 0.75], [-12, 0.7]],
    ['J', J, [-4, 0.6], [-20, 0.6]],
    ['T', T, [-5, 1], [-300, 0]],
    ['P', P, [-60, 1], [-500, 0]],
  ] as [string, any, number[], number[]][])
    for (let i = 0; i < 300; i++) {
      const [u, w] = [r(a, b), r(c, d)];
      // not across a corner
      const near = (x: number) => Math.abs(x) < 1e-2;
      if (near(u - w) || (kind === 'J' && (near(u + 1.5) || near(w + 1.5))))
        continue;
      const off = miss(ck.LAWS[kind], v, u, w, 1e-4);
      assert.ok(off < 1e-6, `${kind} at ${u}, ${w}: ${off}`);
    }
});

test('a slope that is absent is not a slope of zero', () => {
  // closed, it does not grow with u now, but it can
  const [main, gb, ga] = at(law('pos(V(g, s))^2'), { k: 1 }, -1, 0);
  assert.deepEqual(main, [0, 1e-12, -1e-12]);
  assert.deepEqual([gb, ga], [null, null]);
  const grid = law('V(d, s)', 'I(g, s) = pos(V(g, s))');
  assert.deepEqual(at(grid, { k: 1 }, 2, 1)[1], [2, 1 + 1e-12, null]);
  // what is 0 at the moment still adds up with what is not
  const both = law('pos(V(g, s)) + V(g, d) * V(g, s)');
  assert.deepEqual(at(both, { k: 1 }, -1, 3)[0], [-3, 3 + 1e-12, -1 - 1e-12]);
});

test('a function sees its own arguments, not those of its caller', () => {
  const m = law('g1(3)', 'x = V(g, s)\n  f1(y) = x * y\n  g1(x) = f1(x)');
  assert.equal(at(m, { k: 1 }, 5, 0)[0][0], 15);
  const two = law('f(V(g, s), 2)', 'f(a, b) = a / b');
  assert.equal(at(two, { k: 1 }, 5, 0)[0][0], 2.5);
});

/** the arithmetic of text: one line for every operation */
function written(l: Law): string[] {
  const lines: string[] = [];
  const put = (text: string) => {
    lines.push(`t${lines.length} = ${text}`);
    return `t${lines.length - 1}`;
  };
  const s: Arith<string> = {
    k: String,
    add: (a, b) => put(`${a} + ${b}`),
    sub: (a, b) => put(`${a} - ${b}`),
    mul: (a, b) =>
      a === '1' ? b : b === '1' ? a : put(a === '-1' ? `-${b}` : `${a} * ${b}`),
    neg: (a) => put(`-${a}`),
    inv: (a) => put(`1 / ${a}`),
    op: (kind, ...a) => put(`${kind}(${a.join(', ')})`),
    name: (v) => v,
  };
  const out = flowsOf(l, s, (k) => k, 'u', 'w');
  return [...lines, ...out.map((f) => (f ? f.join(' | ') : '-'))];
}

test('what is built', () => {
  const [m] = ck.parseLaws(`
device M "square law" (d, s, g) {
  param B "size"
  param la "slope with the drain voltage"
  I(d, s) = B * pos(V(g, s))^2 * (1 + la * V(d, s))
}`);
  assert.deepEqual(written(m), [
    't0 = max(u, 0)',
    // the choice in the slope of pos(). Its square does not need it,
    // because 2 pos(u) is 0 on that side anyway
    't1 = lt(0, u)',
    't2 = select(t1, 1, 0)',
    't3 = t0 * t0',
    't4 = B * t3',
    // a still factor: once, outside of the loop
    't5 = 2 * B',
    't6 = u - w',
    't7 = la * t6',
    't8 = 1 + t7',
    't9 = t4 * t8',
    't10 = t0 * t8',
    // the slope with V(d, s), once, and not for u and for w
    't11 = la * t4',
    't12 = t11 + 1e-12',
    't13 = t5 * t10',
    't14 = t13 + t12',
    't15 = -t12',
    't9 | t14 | t15',
    '-',
    '-',
  ]);
});
