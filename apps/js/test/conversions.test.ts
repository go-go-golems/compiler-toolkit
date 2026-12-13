// conversions.test.ts — runtime/conversions-*.rtq (CTK-JS-003 design-doc/01 §5.4) against the host: NumberToString
// against String(x); StringToNumber against Number(s), ParseFloat against parseFloat, ParseInt against parseInt;
// Float64Pow against node 22.23.5's Math.pow, recorded in pow-node22.ts (the host may be newer). Grids of hand cases, then seeded random doubles (random bit patterns, integers, short decimals),
// on mid's interpreter (a sample), WebAssembly (more) and native code (a sample, through probes that return a hash of
// the string, since only machine values cross into the native host).

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { buildHost, buildRuntime, compileToSo, hostTarget } from '@go-go-golems/ctk-run/native';
import type { HeapView } from '../src/index.ts';
import { imageModule, onInterpreter, onWasm, place } from './image-harness.ts';
import type { ImageModule, Running } from './image-harness.ts';
import { NO_NATIVE } from './rtq-harness.ts';
import { POW_NODE22 } from './pow-node22.ts';
import { rng } from './rng.ts';

// ---------------------------------------------------------------- probes for engines that only take machine values
const PROBES = `
// FNV-1a over the code units of a string, then its length
macro ProbeHash(s: String): int32 {
  const flat: String = Flatten(s);
  let h: uint32 = 2166136261;
  let i: int32 = 0;
  while (i < flat.length) {
    h = (h ^ Uint32(SeqCharAt(flat, i))) * 16777619;
    i = i + 1;
  }
  return Int32((h ^ Uint32(flat.length)) * 16777619);
}
builtin ProbeFloat64ToString(x: float64): int32 {
  return ProbeHash(Float64ToString(x));
}
// x to its string and back
builtin ProbeRoundTrip(x: float64): float64 {
  return StringToFloat64(Float64ToString(x));
}
`;
function probeHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return Math.imul(h ^ s.length, 16777619) | 0;
}

// a heap of 16 MiB: nothing is collected, and the tests place thousands of strings
const built = imageModule([{ file: 'probes.rtq', source: PROBES }], undefined, 256);

const bitsOf = (x: number): bigint => {
  const dv = new DataView(new ArrayBuffer(8));
  dv.setFloat64(0, x, true);
  return dv.getBigUint64(0, true);
};
const doubleOf = (bits: bigint): number => {
  const dv = new DataView(new ArrayBuffer(8));
  dv.setBigUint64(0, BigInt.asUintN(64, bits), true);
  return dv.getFloat64(0, true);
};

/** an engine as the tests use it: f64 arguments and results as JavaScript numbers */
interface Conv {
  run: Running;
  f64(x: number): unknown;
  toF64(r: unknown): number;
}
const interp = (): Conv => ({ run: onInterpreter(built), f64: bitsOf, toF64: r => doubleOf(r as bigint) });
const wasm = (): Conv => ({ run: onWasm(built), f64: x => x, toF64: r => r as number });

/** the native host: every call of a batch in one session; arguments and results as bit patterns */
function nativeCalls(x: ImageModule, calls: [fn: string, args: ('f64' | 'i32')[], values: number[]][]): bigint[][] {
  // a directory per checkout: the native runtime is built once per directory, and checkouts may differ in its ABI
  const dir = join(tmpdir(), `ctk-js-conversions-native-${createHash('sha256').update(import.meta.url).digest('hex').slice(0, 12)}`);
  mkdirSync(dir, { recursive: true });
  buildRuntime(dir);
  const host = buildHost(dir);
  const so = join(dir, `conversions-${process.pid}.so`);
  compileToSo({ module: x.module, ir: x.ir.clone() }, so, dir, { target: hostTarget() });
  const name = (n: string) => `x${Buffer.from(n).toString('hex')}`;
  const lines = [`instantiate 0 ${so}`];
  for (const [fn, types, values] of calls) lines.push(`invoke 0 ${name(fn)} ${values.map((v, k) => (types[k] === 'f64' ? bitsOf(v) : BigInt.asUintN(64, BigInt(v))).toString(16)).join(' ')}`);
  const out = spawnSync(host, [], { input: lines.join('\n') + '\n', encoding: 'utf8', maxBuffer: 1 << 26 }).stdout.trim().split('\n');
  assert.equal(out[0], 'ok', `the host did not load the module: ${out[0]}`);
  return out.slice(1).map((line, i) => {
    const m = /^ok((?: [0-9a-f]+)*)$/.exec(line);
    if (!m) throw new Error(`${calls[i][0]}(${calls[i][2]}): the host answered ${line}`);
    return m[1].trim().split(' ').map(h => BigInt(`0x${h}`));
  });
}

// ---------------------------------------------------------------- inputs
/** doubles whose shortest digits are interesting: the specification's layout boundaries, subnormals, the extremes */
const DOUBLES = [
  0, -0, 1, -1, 0.1, 0.2, 0.1 + 0.2, 0.3, 1 / 3, 2 / 3, 1.5, -2.5, 100, 123456, 1e21, 1e21 - 65536, 9.999999999999999e20,
  1e20, 123e-20, 1e-6, 1e-7, 1.5e-7, 0.000001, 0.0000015, 0.00001234, 5e-324, -5e-324, 1e-323, 2.225073858507201e-308,
  2.2250738585072014e-308, 1.7976931348623157e308, -1.7976931348623157e308, 2 ** 53, 2 ** 53 - 1, 2 ** 53 + 2,
  2 ** 31, -(2 ** 31), 2 ** 31 - 1, 2 ** 30, -(2 ** 30) - 1, 2 ** 32, 2 ** 63, 2 ** 64, 2 ** -1074, 2 ** -1022, 2 ** 1023,
  NaN, Infinity, -Infinity, Math.PI, Math.E, 1e23, 9007199254740993, 5e-310, 4.9406564584124654e-324, 1.2345678901234567e-5,
  123456789012345680000, 1.7e308, 1e308, 1e-308, 3e-5, 0.5, 0.25, 0.125, 1e15, 1e16, 1e17, 299792458, 6.02214076e23,
  1.602176634e-19, 2.718281828459045, 0.1 * 3, 1 - 1e-16, 1 + 2 ** -52, 4.35, 4.345, 1.005, 8.41, 5e-7, 5e-6,
];

/** seeded random doubles: random bit patterns (finite), integers, short decimals and powers of ten's neighbours */
function randomDoubles(seed: number, count: number): number[] {
  const r = rng(seed);
  const out: number[] = [];
  const u32 = () => r.int(2 ** 32) >>> 0;
  while (out.length < count) {
    const kind = r.int(5);
    let x: number;
    if (kind <= 1) x = doubleOf((BigInt(u32()) << 32n) | BigInt(u32()));
    else if (kind === 2) x = (r.int(2) ? -1 : 1) * Math.floor((u32() * 2 ** 21 + r.int(2 ** 21)) / 2 ** r.int(53));
    else if (kind === 3) x = (r.int(2) ? -1 : 1) * Number(`${r.int(1000000)}e${r.int(60) - 30}`);
    else x = (r.int(2) ? -1 : 1) * 10 ** (r.int(600) - 300) * (1 + (r.int(3) - 1) * 2 ** -52);
    if (Number.isFinite(x)) out.push(x);
  }
  return out;
}

// ---------------------------------------------------------------- NumberToString
for (const [engine, make, samples] of [['interpreter', interp, 300], ['WebAssembly', wasm, 4000]] as const)
  describe(`NumberToString on ${engine}`, () => {
    const c: Conv = make();
    const read = (t: unknown) => c.run.heap().readString(t as bigint);

    test('Float64ToString: the hand grid and seeded random doubles, as String(x)', () => {
      for (const x of [...DOUBLES, ...randomDoubles(5, samples)]) assert.equal(read(c.run.call('Float64ToString', [c.f64(x)])), String(x), `${x} (bits ${bitsOf(x).toString(16)})`);
    });

    test('NumberToString of Smis and HeapNumbers; Int32ToString', () => {
      for (const x of [0, -0, 1, -1, 42, -42, 2 ** 30 - 1, -(2 ** 30), 2 ** 31 - 1, -(2 ** 31), 0.5, -1e-7, 1e21, NaN]) {
        const t = place(c.run, (h: HeapView) => h.number(x));
        assert.equal(read(c.run.call('NumberToString', [t])), String(x));
      }
      for (const i of [0, 9, 10, -10, 99, 100, 2 ** 31 - 1, -(2 ** 31), 123456789, -987654321]) assert.equal(read(c.run.call('Int32ToString', [i])), String(i));
    });
  });

describe('NumberToString on native code', { skip: NO_NATIVE }, () => {
  test('Float64ToString: a sample, as hashes of String(x)', () => {
    const xs = [...DOUBLES, ...randomDoubles(6, 1000)];
    const out = nativeCalls(built, xs.map(x => ['ProbeFloat64ToString', ['f64'], [x]]));
    xs.forEach((x, i) => assert.equal(Number(BigInt.asIntN(32, out[i][0])), probeHash(String(x)), String(x)));
  });
});

// ---------------------------------------------------------------- Float64Pow, against node 22.23.5's recorded results
const POW = POW_NODE22.map(([x, y, p]) => [doubleOf(BigInt(`0x${x}`)), doubleOf(BigInt(`0x${y}`)), doubleOf(BigInt(`0x${p}`))] as const);
const samePow = (got: number, want: number) => (Number.isNaN(want) ? Number.isNaN(got) : Object.is(got, want));

for (const [engine, make, step] of [['interpreter', interp, 7], ['WebAssembly', wasm, 1]] as const)
  describe(`Float64Pow on ${engine}`, () => {
    const c: Conv = make();
    test("V8 12.4's pow: the special-value grid and seeded random pairs, as node 22.23.5 computes them", () => {
      for (let i = 0; i < POW.length; i += step) {
        const [x, y, want] = POW[i];
        const got = c.toF64(c.run.call('Float64Pow', [c.f64(x), c.f64(y)]));
        assert.ok(samePow(got, want), `pow(${x}, ${y}): ${got}, node 22.23.5 ${want}`);
      }
    });
  });

describe('Float64Pow on native code', { skip: NO_NATIVE }, () => {
  test("V8 12.4's pow: every recorded pair", () => {
    const out = nativeCalls(built, POW.map(([x, y]) => ['Float64Pow', ['f64', 'f64'], [x, y]]));
    POW.forEach(([x, y, want], i) => assert.ok(samePow(doubleOf(out[i][0]), want), `pow(${x}, ${y}): ${doubleOf(out[i][0])}, node 22.23.5 ${want}`));
  });
});

// ---------------------------------------------------------------- strings to numbers: inputs
const nextUp = (x: number): number => doubleOf(bitsOf(x) + 1n);
/** the exact decimal of m × 2^e, as digits and a decimal exponent ("d…de-k") */
function exactDecimal(m: bigint, e: number): string {
  return e >= 0 ? (m << BigInt(e)).toString() : `${m * 5n ** BigInt(-e)}e-${-e}`;
}
/** the exact midpoint between a positive finite double and the next one up, as a decimal string */
function midpoint(x: number): string {
  const b = bitsOf(x);
  const biased = Number(b >> 52n);
  const frac = b & ((1n << 52n) - 1n);
  const [m, e] = biased === 0 ? [frac, -1074] : [frac | (1n << 52n), biased - 1075];
  return exactDecimal(2n * m + 1n, e - 1);
}
/** the midpoint's digits with one more nonzero digit (just above it), or with the last digit lowered (just below) */
const nudge = (mid: string, up: boolean): string => {
  const [digits, exp = '0'] = mid.split('e');
  if (up) return `${digits}1e${Number(exp) - 1}`;
  const last = digits.length - 1;
  return `${digits.slice(0, last)}${Number(digits[last]) - 1}e${exp}`;
};

const WHITE = ['\t', '\n', '\v', '\f', '\r', ' ', ' ', ' ', ' ', ' ', ' ', ' ', ' ', ' ', ' ', '　', '﻿'];
const NOT_WHITE = ['᠎', '​', '\u0085', '­', 'x'];
/** hand cases for StringToNumber: grammar, whitespace, radixes, extremes, halfway cases (Eisel-Lemire's paper, Nigel
 * Tao's blog post, and the exact midpoints of subnormals and extremes) */
const STRINGS = [
  '', ' ', '0', '-0', '+0', '00', '0.', '.0', '.', '+', '-', '+.', '1.', '.5', '-.5', '+.5e1', '1e', '1e+', '1e-', 'e5', '1e5', '1E5', '1e+5', '1e-5', '1.5e', '1_0', '1,0', '1 0', '- 1', '--1', '+-1',
  '0x', '0x1F', '0X1f', '-0x1F', '+0x1', '0x1g', '0xG', '0b', '0b101', '0B11', '0b2', '0o', '0o17', '0O7', '0o8', '0x00', '0x' + 'f'.repeat(13), '0x' + 'f'.repeat(14), '0x' + 'f'.repeat(30), '0b' + '1'.repeat(54), '0b1' + '0'.repeat(52) + '1', '0b1' + '0'.repeat(52) + '11', '0b1' + '0'.repeat(52) + '1' + '0'.repeat(10), '0b1' + '0'.repeat(51) + '11', '0o' + '7'.repeat(30), '0x1' + '0'.repeat(256),
  'Infinity', '+Infinity', '-Infinity', 'infinity', 'INFINITY', 'Inf', 'Infinit', 'Infinityx', ' Infinity ', 'NaN', '-NaN',
  '5e-324', '-5e-324', '2e-324', '2.4703282292062327e-324', '2.4703282292062328e-324', '3e-324', '7.4e-324', '2.225073858507201e-308', '2.2250738585072011e-308', '2.2250738585072014e-308', '4.9406564584124654e-324',
  '1.7976931348623157e308', '1.7976931348623158e308', '1.7976931348623159e308', '1.797693134862315807e308', '1e308', '1e309', '1e1000', '1e-1000', '1e2147483647', '1e-2147483648', '1e99999999999999999999', '0e99999999999999999999', '0.0000000000000000000000001e10',
  '9007199254740991', '9007199254740992', '9007199254740993', '9007199254740994', '9007199254740995', '18014398509481985', '0.1', '0.2', '0.3', '0.30000000000000004', '1e21', '1e-7', '123e-20', '1e22', '1e23', '8.41e21', '3.14159', '-3.14159e-10',
  '1.00000000000000011102230246251565404236316680908203125', '1.00000000000000011102230246251565404236316680908203124', '1.00000000000000011102230246251565404236316680908203126', '1.000000000000000111022302462515654042363166809082031250000000001',
  '9007199254740993.0000000000000000000000000000000000001', '7.3177701707893310e+15', '2.2250738585072012e-308', '1448997445238699', '4503599627370496.5', '4503599627370497.5', '1.8014398509481984e16', '1.234567890123456789012345678901234567890e-30',
  '0.' + '0'.repeat(400) + '1e400', '1' + '0'.repeat(400) + 'e-400', '1' + '0'.repeat(20), '1'.repeat(800), '1'.repeat(801) + 'e-800', '9'.repeat(1000) + 'e-1000', '0.' + '9'.repeat(900),
  ...WHITE.map(w => `${w}42${w}`), ...NOT_WHITE.map(w => `${w}42`), WHITE.join('') + '-7.5' + WHITE.join(''), '　', WHITE.join(''), 'Ā', '1Ā', '１',
];

/** seeded random strings that read as numbers (and some that do not): each double's String, toExponential, toFixed
 * and toPrecision forms, exact midpoints and their neighbours, long digit strings, padded and signed */
function randomStrings(seed: number, count: number): string[] {
  const r = rng(seed);
  const out: string[] = [];
  const doubles = randomDoubles(seed + 1, count);
  for (let k = 0; out.length < count; k++) {
    const x = Math.abs(doubles[k % doubles.length]);
    let s: string;
    switch (r.int(9)) {
      case 0:
        s = String(x);
        break;
      case 1:
        s = x.toExponential(r.int(21));
        break;
      case 2:
        s = x < 1e21 ? x.toFixed(r.int(30)) : String(x);
        break;
      case 3:
        s = x.toPrecision(1 + r.int(100));
        break;
      case 4:
      case 5: {
        const mid = x > 0 && x < 1.7976931348623157e308 ? midpoint(x) : '0';
        s = r.int(3) === 0 ? mid : nudge(mid, r.int(2) === 0);
        break;
      }
      case 6: {
        // a long run of digits with a point somewhere and an exponent
        const n = 1 + r.int(r.int(2) ? 40 : 900);
        let d = '';
        for (let i = 0; i < n; i++) d += String(r.int(10));
        const at = r.int(n + 1);
        s = `${d.slice(0, at)}.${d.slice(at)}e${r.int(700) - 350}`;
        break;
      }
      case 7:
        s = `0${r.pick(['x', 'X', 'o', 'b'])}${Math.floor(x % 2 ** 53).toString(r.pick([16, 8, 2]))}`;
        break;
      default:
        s = String(r.int(2 ** 31) - 2 ** 30);
    }
    if (r.int(4) === 0) s = (r.int(2) ? '-' : '+') + s;
    if (r.int(4) === 0) s = r.pick(WHITE) + s + r.pick(WHITE);
    if (r.int(12) === 0) s = s + r.pick(['x', '.', 'e', '1e', 'Infinity', ' 1']);
    out.push(s);
  }
  return out;
}

/** parseInt cases: digit strings in a radix with junk after them, radix 0 and 16 with prefixes, invalid radixes */
function randomParseInts(seed: number, count: number): [string, number][] {
  const r = rng(seed);
  const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const out: [string, number][] = [];
  while (out.length < count) {
    const radix = r.pick([0, 0, 2, 3, 4, 5, 7, 8, 10, 10, 10, 12, 16, 16, 20, 32, 36, 1, 37, -1, 2 ** 31 - 1]);
    const base = radix >= 2 && radix <= 36 ? radix : 10;
    const n = 1 + r.int(r.int(3) ? 25 : 400);
    let s = '';
    for (let i = 0; i < n; i++) {
      const d = r.int(base);
      s += d < 10 ? String(d) : r.int(2) ? DIGITS[d] : DIGITS[d + 26];
    }
    if (r.int(3) === 0) s = r.pick(['0x', '0X', '0']) + s;
    if (r.int(3) === 0) s = r.pick(['-', '+']) + s;
    if (r.int(3) === 0) s = r.pick(WHITE) + s;
    if (r.int(3) === 0) s += r.pick(['z', '.5', 'e3', ' ', 'g', '9']);
    out.push([s, radix]);
  }
  return out;
}
const PARSE_INTS: [string, number][] = [
  ['', 0], ['12', 0], ['-0', 0], ['+0', 0], ['0', 0], ['-', 0], ['+', 0], ['0x', 0], ['0x', 16], ['0x', 10], ['0x1f', 0], ['0X1F', 16], ['0x1f', 10], ['0x1f', 17], ['  -0x10', 0], ['- 1', 0],
  ['z', 36], ['Z', 36], ['10', 2], ['12', 2], ['2', 2], ['12', 1], ['12', 37], ['12', -1], ['1e3', 0], ['0.5', 0], ['-0.5', 0], ['00012', 0], ['0017', 0], ['0b11', 0], ['0o7', 0],
  ['9'.repeat(30), 10], ['9'.repeat(309), 10], ['9'.repeat(400), 10], ['1'.repeat(400), 10], ['9007199254740993', 10], ['9007199254740993', 0], ['18014398509481985', 10],
  ['1'.repeat(80), 2], ['1' + '0'.repeat(52) + '1', 2], ['1' + '0'.repeat(52) + '11', 2], ['1' + '0'.repeat(51) + '11', 2], ['f'.repeat(20), 16], ['f'.repeat(300), 16], ['v'.repeat(30), 32], ['3'.repeat(40), 4], ['7'.repeat(30), 8],
  ['zzzzzzzzzzzzzz', 36], ['123456789abcdefghijk', 23], ['1'.repeat(60), 3], ['z'.repeat(300), 36], ['　﻿42', 0], ['᠎42', 0], ['Infinity', 0], ['Infinity', 36],
];

// ---------------------------------------------------------------- StringToNumber, ParseFloat, ParseInt
// mid's interpreter runs a sample: strings of at most 40 code units whose value is not near the ends of the double
// range, and two long ones. (The exact decimal fallback shifts hundreds of digits per step for long strings and for
// values near 5e-324 or 1.8e308, which takes seconds per string on the interpreter under TK_CHECKS; WebAssembly and
// native code run them all.)
const LONG_ON_INTERPRETER = ['9'.repeat(1000) + 'e-1000', '1.00000000000000011102230246251565404236316680908203125'];
const onInterpreterToo = (s: string): boolean => {
  const x = Math.abs(parseFloat(s.replace(/^[^0-9.+-]*/, '')));
  return s.length <= 40 && !(x > 0 && (x < 1e-290 || x > 1e290));
};
for (const [engine, make, samples] of [['interpreter', interp, 100], ['WebAssembly', wasm, 3000]] as const)
  describe(`strings to numbers on ${engine}`, () => {
    const c: Conv = make();
    const str = (s: string) => place(c.run, (h: HeapView) => h.string(s));
    const num = (t: unknown) => c.run.heap().read(t as bigint);
    const show = (s: string) => JSON.stringify(s.length > 80 ? `${s.slice(0, 40)}…${s.slice(-40)}` : s);
    const all = [...STRINGS, ...randomStrings(7, samples)];
    const strings = engine === 'interpreter' ? [...all.filter(onInterpreterToo), ...LONG_ON_INTERPRETER] : all;

    test('StringToNumber: the hand grid and seeded random strings, as Number(s)', () => {
      for (const s of strings) assert.ok(Object.is(num(c.run.call('StringToNumber', [str(s)])), Number(s)), `${show(s)}: ${num(c.run.call('StringToNumber', [str(s)]))}, Number(s) ${Number(s)}`);
    });

    test('StringToNumber gives a Smi exactly when the value is one', () => {
      for (const s of ['0', '-0', '1', '-1', '1.0', '1073741823', '-1073741824', '2147483647', '-2147483648', '2147483648', '0.5', '1e3', '0x10']) {
        const t = c.run.call('StringToNumber', [str(s)]) as bigint;
        assert.equal(c.run.heap().isSmi(t), c.run.heap().isSmi(place(c.run, h => h.number(Number(s)))), s);
      }
    });

    test('random doubles to string and back', () => {
      for (const x of randomDoubles(8, samples)) {
        const back = c.toF64(c.run.call('StringToFloat64', [c.run.call('Float64ToString', [c.f64(x)])]));
        // -0's string is "0"
        assert.ok(Object.is(back, x) || (x === 0 && back === 0), `${x}: back ${back}`);
      }
    });

    test('ParseFloat: prefixes, as parseFloat(s)', () => {
      for (const s of [...strings, 'Infinityx', '1e5.5', '1.2.3', '.e1', '-.5e', '0x10', '1ex', ' \n-0', ' 1', '᠎1']) {
        assert.ok(Object.is(num(c.run.call('ParseFloat', [str(s)])), parseFloat(s)), `${show(s)}: ${num(c.run.call('ParseFloat', [str(s)]))}, parseFloat ${parseFloat(s)}`);
      }
    });

    test('ParseInt: radixes, prefixes, long digit strings, as parseInt(s, radix)', () => {
      for (const [s, radix] of [...PARSE_INTS, ...randomParseInts(9, samples)].filter(([s]) => engine !== 'interpreter' || s.length <= 40)) {
        const got = num(c.run.call('ParseInt', [str(s), radix]));
        const want = parseInt(s, radix);
        // past 2^53 in a radix that is neither 10 nor a power of two, V8 accumulates in doubles, and its answer on
        // AArch64 differs from x86-64's (fused multiply-add; gate r2254 on bling). The port gives x86-64's: on another
        // machine the host is no oracle for those
        if (process.arch !== 'x64' && Math.abs(want) >= 2 ** 53 && ![0, 2, 4, 8, 10, 16, 32].includes(radix)) continue;
        assert.ok(Object.is(got, want), `parseInt(${show(s)}, ${radix}): ${got}, the host ${want}`);
      }
    });
  });

describe('strings to numbers on native code', { skip: NO_NATIVE }, () => {
  test('random doubles to string and back', () => {
    const xs = [...DOUBLES.filter(x => Number.isFinite(x)), ...randomDoubles(10, 1000)];
    const out = nativeCalls(built, xs.map(x => ['ProbeRoundTrip', ['f64'], [x]]));
    xs.forEach((x, i) => assert.ok(Object.is(doubleOf(out[i][0]), x) || (x === 0 && doubleOf(out[i][0]) === 0), `${x}: back ${doubleOf(out[i][0])}`));
  });
});
