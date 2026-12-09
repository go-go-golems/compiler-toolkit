// conversions.test.ts — runtime/conversions.rtq (CTK-JS-003 design-doc/01 §5.4) against the host: NumberToString
// against String(x); Float64Pow against node 22.23.5's Math.pow, recorded in pow-node22.ts (the host may be newer). Grids of hand cases, then seeded random doubles (random bit patterns, integers, short decimals),
// on mid's interpreter (a sample), WebAssembly (more) and native code (a sample, through probes that return a hash of
// the string, since only machine values cross into the native host).

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { buildHost, buildRuntime, compileToSo, hostTarget } from '@go-go-golems/ctk-wasm/native';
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
`;
function probeHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return Math.imul(h ^ s.length, 16777619) | 0;
}

const built = imageModule([{ file: 'probes.rtq', source: PROBES }]);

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
  compileToSo({ module: x.shell, ir: x.ir.clone() }, so, dir, { target: hostTarget() });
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
