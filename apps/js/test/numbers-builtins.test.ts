// numbers-builtins.test.ts — the generic builtins' fast paths leave everything that is not two Numbers to the generic
// path (CTK-JS-013 design-doc/01 §3.1, property P2): strings with strings, strings with Numbers and Numbers with strings
// concatenate, convert or compare as the host does. generic-builtins.test.ts checks the Numbers and the oddballs on every
// engine; strings need the image (image-harness.ts), so this file runs on WebAssembly. The order of conversions of
// objects (valueOf, toString, a throwing one) needs functions: corpus/numbers.js checks it whole.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GLOBAL, root } from '../src/index.ts';
import type { HeapView } from '../src/index.ts';
import { imageModule, onWasm, place } from './image-harness.ts';
import { rng } from './rng.ts';

const SEED = Number(process.env['CTK_JS_RTQ_SEED'] ?? 20261209);
const STRINGS = ['', '0', '-0', '1', ' 2.5 ', '1e3', '0x10', '0b11', 'Infinity', '-Infinity', 'NaN', 'abc', '12abc', '9007199254740993', '\t\n7\n'];
const NUMBERS = [0, -0, 1, -1, 2.5, -2.5, 2 ** 31 - 1, -(2 ** 31), 2 ** 31, 2 ** 53, NaN, Infinity, -Infinity, 5e-324, 1e21];

type Host = (a: any, b: any) => unknown;
const BINARY: [string, Host][] = [
  ['GenericAdd', (a, b) => a + b],
  ['GenericSubtract', (a, b) => a - b],
  ['GenericMultiply', (a, b) => a * b],
  ['GenericDivide', (a, b) => a / b],
  ['GenericModulus', (a, b) => a % b],
  ['GenericBitwiseOr', (a, b) => a | b],
  ['GenericShiftRightLogical', (a, b) => a >>> b],
  ['GenericLessThan', (a, b) => a < b],
  ['GenericLessThanOrEqual', (a, b) => a <= b],
  ['GenericGreaterThan', (a, b) => a > b],
  ['GenericGreaterThanOrEqual', (a, b) => a >= b],
  ['GenericEqual', (a, b) => a == b],
  ['GenericStrictEqual', (a, b) => a === b],
];
const UNARY: [string, (a: any) => unknown][] = [
  ['GenericIncrement', a => +a + 1],
  ['GenericDecrement', a => +a - 1],
  ['GenericNegate', a => -a],
  ['ToNumber', a => +a],
];
const BOOLEAN = new Set(['GenericLessThan', 'GenericLessThanOrEqual', 'GenericGreaterThan', 'GenericGreaterThanOrEqual', 'GenericEqual', 'GenericStrictEqual']);

const show = (x: unknown): string => (Object.is(x, -0) ? '-0' : JSON.stringify(x) ?? String(x));

test(`the generic builtins on strings and Numbers agree with the host (WebAssembly, seed ${SEED})`, () => {
  const run = onWasm(imageModule());
  const make = (x: string | number) => place(run, (h: HeapView) => (typeof x === 'string' ? h.string(x) : h.number(x)));
  const read = (t: unknown): unknown => {
    const h = run.heap();
    const v = t as bigint;
    if (h.isSmi(v)) return h.read(v);
    const cls = h.classOf(v);
    if (cls === 'HeapNumber') return h.read(v);
    if (cls.includes('String')) return h.readString(v);
    return h.value(v);
  };
  const r = rng(SEED);
  const values: (string | number)[] = [...STRINGS, ...NUMBERS];
  // every string with every value both ways, and seeded random pairs of a string and a number
  const pairs: [string | number, string | number][] = [];
  for (const s of STRINGS) for (const x of values) pairs.push([s, x], [x, s]);
  for (let i = 0; i < 200; i++) {
    const s = r.pick(STRINGS);
    const x = (r.next() - 0.5) * 2 ** r.int(40);
    pairs.push(r.next() < 0.5 ? [s, x] : [x, s]);
  }
  let checked = 0;
  for (const [name, host] of BINARY)
    for (const [a, b] of pairs) {
      const got = run.call(name, [make(a), make(b)]);
      const want = host(a, b);
      const where = `${name}(${show(a)}, ${show(b)})`;
      assert.equal(run.global(GLOBAL.pending_exception), BigInt(root('the_hole')), `${where}: threw`);
      if (BOOLEAN.has(name)) assert.equal(got, want ? 1 : 0, where);
      else assert.ok(Object.is(read(got), want), `${where}: ${show(read(got))}, want ${show(want)}`);
      checked++;
    }
  for (const [name, host] of UNARY)
    for (const s of STRINGS) {
      const got = read(run.call(name, [make(s)]));
      assert.ok(Object.is(got, host(s)), `${name}(${show(s)}): ${show(got)}, want ${show(host(s))}`);
      checked++;
    }
  assert.ok(checked > 10_000, `${checked}`);
});
