// math-probes.ts — what math.test.ts and CTK-JS-004's scripts/02-math-against-node22.ts share: the inputs (a grid of
// special values, pairs for the two-argument functions, seeded generated doubles), the rtq probes that run runtime/
// math.rtq on an engine, and the hash of a run's results.
//
// Three probes:
//   ProbeMathCall(which, argc, x, y)    calls Math[MATH_FUNCTIONS[which][0]] the way compiled code does (LoadGlobal,
//                                       GetProperty, Call0/1/2), and gives ToNumber of the result as a double
//   ProbeMathCore(which, x, y)          HASHED[which]'s double operation
//   ProbeMathHash(which, count, …)      runs HASHED[which]'s double operation on `count` generated inputs inside the
//                                       engine and returns the hash of the results: 10^5 inputs need no host round trips
//
// The generator is splitmix64's output function on a counter (the k-th number of seed s is mix(s + (k + 1) γ)), so that
// rtq and TypeScript compute input i directly: 4i decides the kind (one in four any bit pattern, else a double whose
// exponent is uniform in [eLo, eHi] with a random mantissa, and a random sign when `signed`), 4i + 1 and 4i + 2 give the
// bits. The hash: h = (h ^ bits) × the FNV-1a prime, then h ^= h >> 32, from the FNV offset basis; every NaN counts as
// 0x7FF8000000000000.
//
// The fixture (math-node22.ts) holds results in the order of these inputs: changing GRID, PAIR_VALUES, INTS, HASHED or
// the generator means regenerating it with the script.

import { tk } from '@go-go-golems/compiler-toolkit';
import { runtimeImage, RuntimeModule, compileRtq, runtimeSources } from '../src/index.ts';
import { MATH_FUNCTIONS } from '../src/math.ts';
import { keepRoots } from '../src/rtq/gc.ts';
import type { ImageModule } from './image-harness.ts';

export { MATH_FUNCTIONS };

/** the double operation of each hashed function: [JS name, rtq callee, arity, generator of x, generator of y] where a
 * generator is [eLo, eHi, signed] */
export type Gen = [eLo: number, eHi: number, signed: 0 | 1];
export const HASHED: [name: string, callee: string, arity: 1 | 2, gx: Gen, gy?: Gen][] = [
  ['abs', 'Float64Abs', 1, [-30, 60, 1]],
  ['acos', 'Float64Acos', 1, [-40, -1, 1]],
  ['acosh', 'Float64Acosh', 1, [0, 40, 0]],
  ['asin', 'Float64Asin', 1, [-40, -1, 1]],
  ['asinh', 'Float64Asinh', 1, [-40, 40, 1]],
  ['atan', 'Float64Atan', 1, [-40, 70, 1]],
  ['atanh', 'Float64Atanh', 1, [-40, -1, 1]],
  ['atan2', 'Float64Atan2', 2, [-40, 40, 1], [-40, 40, 1]],
  ['ceil', 'Float64Ceil', 1, [-30, 60, 1]],
  ['cbrt', 'Float64Cbrt', 1, [-1022, 1023, 1]],
  ['expm1', 'Float64Expm1', 1, [-30, 10, 1]],
  ['cos', 'Float64Cos', 1, [-30, 70, 1]],
  ['cosh', 'Float64Cosh', 1, [-30, 10, 1]],
  ['exp', 'Float64Exp', 1, [-30, 10, 1]],
  ['floor', 'Float64Floor', 1, [-30, 60, 1]],
  ['fround', 'Float64RoundToFloat32', 1, [-160, 140, 1]],
  ['log', 'Float64Log', 1, [-1022, 1023, 0]],
  ['log1p', 'Float64Log1p', 1, [-60, 10, 1]],
  ['log2', 'Float64Log2', 1, [-1022, 1023, 0]],
  ['log10', 'Float64Log10', 1, [-1022, 1023, 0]],
  ['pow', 'Float64Pow', 2, [-20, 20, 1], [-10, 10, 1]],
  ['round', 'Float64Round', 1, [-30, 60, 1]],
  ['sign', 'Float64Sign', 1, [-30, 60, 1]],
  ['sin', 'Float64Sin', 1, [-30, 70, 1]],
  ['sinh', 'Float64Sinh', 1, [-30, 10, 1]],
  ['sqrt', 'Float64Sqrt', 1, [-1022, 1023, 1]],
  ['tan', 'Float64Tan', 1, [-30, 70, 1]],
  ['tanh', 'Float64Tanh', 1, [-30, 10, 1]],
  ['trunc', 'Float64Trunc', 1, [-30, 60, 1]],
];
/** the seed of function i's x (its y's: + 1000003) */
export const hashSeed = (i: number): number => 20261209 + 7919 * i;
/** the counts the fixture has hashes for: samples (mid's interpreter), and the design's 10^5 */
export const HASH_COUNTS = [100, 1000, 100000] as const;

const dv = new DataView(new ArrayBuffer(8));
export const bitsOf = (x: number): bigint => (dv.setFloat64(0, x, true), dv.getBigUint64(0, true));
export const doubleOf = (b: bigint): number => (dv.setBigUint64(0, BigInt.asUintN(64, b), true), dv.getFloat64(0, true));

// ---------------------------------------------------------------- the generator and the hash, in TypeScript
const M64 = (1n << 64n) - 1n;
const GAMMA = 0x9e3779b97f4a7c15n;
function mix(z0: bigint): bigint {
  let z = z0;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & M64;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & M64;
  return z ^ (z >> 31n);
}
const rand = (seed: bigint, k: bigint): bigint => mix((seed + (k + 1n) * GAMMA) & M64);
/** generated input i of a seed */
export function generated(seed: number, i: number, [eLo, eHi, signed]: Gen): number {
  const s = BigInt(seed >>> 0);
  const k = 4n * BigInt(i);
  const r = rand(s, k);
  if ((r & 3n) === 0n) return doubleOf(rand(s, k + 1n));
  const e = BigInt(eLo) + (rand(s, k + 1n) % BigInt(eHi - eLo + 1));
  const m = rand(s, k + 2n) & 0xfffffffffffffn;
  const sign = signed ? r & 0x8000000000000000n : 0n;
  return doubleOf(sign | ((e + 1023n) << 52n) | m);
}
export const HASH_BASIS = 0xcbf29ce484222325n;
export function hashStep(h: bigint, x: number): bigint {
  const b = Number.isNaN(x) ? 0x7ff8000000000000n : bitsOf(x);
  const p = ((h ^ b) * 0x100000001b3n) & M64;
  return p ^ (p >> 32n);
}

// ---------------------------------------------------------------- the explicit inputs
const ln2 = Math.LN2;
const ulpUp = (x: number) => doubleOf(bitsOf(x) + 1n);
const ulpDown = (x: number) => doubleOf(bitsOf(x) - 1n);
/** special values and fdlibm's thresholds (each function's branches), for every one-argument function */
export const GRID: number[] = [
  0, -0, 1, -1, 0.5, -0.5, 2, -2, 3, -3, Infinity, -Infinity, NaN, 5e-324, -5e-324, 1e-323, 2.225073858507201e-308, 2.2250738585072014e-308,
  -2.2250738585072014e-308, 1.7976931348623157e308, -1.7976931348623157e308, 2 ** 1023, 1e300, -1e300, 1e-300, 1e22, -1e22, 2 ** 52, 2 ** 53,
  2 ** 60, 2 ** 64, 2 ** 66, 2 ** 31, 2 ** 31 - 1, -(2 ** 31), 2 ** 32, 2 ** 32 + 1, 4294967295.5, -4294967296.5,
  // multiples of π, and the trigonometric reduction's thresholds (π/4, 3π/4, 2^19 π/2, the last n of npio2_hw)
  Math.PI, -Math.PI, Math.PI / 2, -Math.PI / 2, Math.PI / 4, ulpUp(Math.PI / 4), 3 * Math.PI / 4, 2 * Math.PI, 10 * Math.PI, 100 * Math.PI,
  31 * Math.PI / 2, 32 * Math.PI / 2, 33 * Math.PI / 2, 2 ** 19 * Math.PI / 2, 2 ** 20 * Math.PI / 2, 6381956970095103 * 2 ** 797,
  5.319372648326541e+255, Math.PI * 1e10, 1.5707963267948966, 1.5707963267948968, 3.141592653589793, 3.1415926535897936, 1e15,
  // small arguments: 2^-27, 2^-28, 2^-29, 2^-54, 2^-57 and their neighbours
  2 ** -27, ulpDown(2 ** -27), 2 ** -28, ulpDown(2 ** -28), -(2 ** -28), 2 ** -29, 2 ** -54, ulpDown(2 ** -54), 2 ** -57, 1e-10, -1e-10,
  0.1, -0.1, 0.25, 0.3, 0.4375, 0.6744, 0.6875, 0.75, 0.78125, 0.975, 1.1875, 1.5, 2.4375, -2.4375, 1 / 3, 2 / 3, 1 + 2 ** -52, 1 - 2 ** -53,
  -1 - 2 ** -52, -1 + 2 ** -53, 0.29289321881345254, -0.29289321881345254, 0.41421356237309503, 0.7071067811865476, 1.4142135623730951,
  // the exponentials' thresholds: 0.5 ln2, 1.5 ln2, 56 ln2, 22, overflow and underflow
  0.5 * ln2, 1.5 * ln2, -1.5 * ln2, 56 * ln2, -56 * ln2, 22, -22, 709.782712893384, 709.7827128933841, -709.782712893384, 710.4758600739439,
  710.475860073944, -710.4758600739439, -745.1332191019411, -745.1332191019412, -708.3964185322641, 1024, -1074, -1075, 10, -10, 20, 50, 100,
  // rounding
  2.5, -2.5, 4.5, -4.5, 0.49999999999999994, -0.49999999999999994, 4503599627370495.5, -4503599627370495.5, 4503599627370497, 1.2345e10,
  // float32 boundaries
  3.4028234663852886e38, 3.4028235677973366e38, 3.4028235677973362e38, 1.401298464324817e-45, 7.006492321624085e-46, 7.006492321624087e-46,
  1.1754943508222875e-38, 16777217, 0.1 + 0.2, 1.0000001,
];

/** pairs for the two-argument functions: every combination of these */
export const PAIR_VALUES: number[] = [0, -0, 1, -1, 0.5, -2.5, 3, Infinity, -Infinity, NaN, 5e-324, 1.7976931348623157e308, 1e-300, 1e300, Math.PI, -Math.PI / 2, 2 ** 31, -(2 ** 31) - 1, 2 ** 53 + 2, 1 / 3, 7, -7.5, 0.1, 2 ** -60];
export const PAIRS: [number, number][] = PAIR_VALUES.flatMap(x => PAIR_VALUES.map(y => [x, y] as [number, number]));

/** int32-ish arguments for clz32 and imul */
export const INTS: number[] = [0, 1, -1, 2, 3, 7, 255, 256, 65535, 65536, 0x7fffffff, -0x80000000, 0x80000000, 0xffffffff, 0x100000000, 0x100000001, 2 ** 53, -(2 ** 53), 1e21, 123456789, -123456789, 0.5, -0.5, 3.7, -3.7, NaN, Infinity, -Infinity, -0];
export const INT_PAIRS: [number, number][] = INTS.flatMap(x => INTS.map(y => [x, y] as [number, number]));

/** the explicit cases of each JavaScript function: [name, arguments][] */
export function explicitCases(): [string, number[]][] {
  const out: [string, number[]][] = [];
  for (const [name, length] of MATH_FUNCTIONS) {
    if (name === 'random') continue;
    if (name === 'clz32') for (const x of [...INTS, ...GRID]) out.push([name, [x]]);
    else if (name === 'imul') for (const p of INT_PAIRS) out.push([name, p]);
    else if (length === 1) for (const x of GRID) out.push([name, [x]]);
    else for (const p of PAIRS) out.push([name, p]);
    // the variadic ones with no argument and with one
    if (['max', 'min', 'hypot'].includes(name)) {
      out.push([name, []]);
      for (const x of PAIR_VALUES) out.push([name, [x]]);
    }
  }
  return out;
}

// ---------------------------------------------------------------- the rtq probes
const names = MATH_FUNCTIONS.map(([n], i) => `  if (which == ${i}) {\n    return "${n}";\n  }`).join('\n');
const gen = (v: string, seed: string, k: string) => `
    // input ${v}: generated(${seed}, i, [${v}Lo, ${v}Hi, ${v}Signed])
    let ${v}: float64 = 0.0;
    const ${v}r: uint64 = ProbeRand(${seed}, ${k});
    if ((${v}r & 3) == 0) {
      ${v} = BitsToFloat64(ProbeRand(${seed}, ${k} + 1));
    } else {
      const ${v}e: uint64 = ChangeInt32ToInt64U(${v}Lo) + ProbeRand(${seed}, ${k} + 1) % ChangeInt32ToInt64U(${v}Hi - ${v}Lo + 1);
      const ${v}m: uint64 = ProbeRand(${seed}, ${k} + 2) & 0xFFFFFFFFFFFFF;
      let ${v}s: uint64 = 0;
      if (${v}Signed != 0) {
        ${v}s = ${v}r & 0x8000000000000000;
      }
      ${v} = BitsToFloat64(${v}s | ((${v}e + 1023) << 52) | ${v}m);
    }`;
const calls = HASHED.map(([, callee, arity], i) => `    if (which == ${i}) {\n      res = ${callee}(${arity === 1 ? 'x' : 'x, y'});\n    }`).join('\n');
const cores = HASHED.map(([, callee, arity], i) => `  if (which == ${i}) {\n    return ${callee}(${arity === 1 ? 'x' : 'x, y'});\n  }`).join('\n');

export const MATH_PROBES = `
macro ProbeMathName(which: int32): String {
${names}
  return "";
}
transitioning builtin ProbeMathCall(which: int32, argc: int32, x: float64, y: float64): float64 {
  const math: Object = LoadGlobal("Math");
  const f: Object = GetProperty(math, ProbeMathName(which));
  if (argc == 0) {
    return ToFloat64(Call0(f, math));
  }
  if (argc == 1) {
    return ToFloat64(Call1(f, math, Float64ToNumber(x)));
  }
  return ToFloat64(Call2(f, math, Float64ToNumber(x), Float64ToNumber(y)));
}
// HASHED[which]'s double operation (no allocation, no call through the function table: mid's interpreter runs it)
builtin ProbeMathCore(which: int32, x: float64, y: float64): float64 {
${cores}
  return 0.0;
}
// an int32 as a uint64 with its sign extended (the generator's exponents may be negative)
macro ChangeInt32ToInt64U(x: int32): uint64 {
  return Unsigned(ChangeInt32ToInt64(x));
}
macro ProbeMix(z0: uint64): uint64 {
  let z: uint64 = z0;
  z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9;
  z = (z ^ (z >> 27)) * 0x94D049BB133111EB;
  return z ^ (z >> 31);
}
macro ProbeRand(seed: uint64, k: uint64): uint64 {
  return ProbeMix(seed + (k + 1) * 0x9E3779B97F4A7C15);
}
builtin ProbeMathHash(which: int32, count: int32, seedX: int32, xLo: int32, xHi: int32, xSigned: int32, yLo: int32, yHi: int32, ySigned: int32): uint64 {
  const sx: uint64 = ChangeUint32ToUint64(seedX);
  const sy: uint64 = ChangeUint32ToUint64(seedX + 1000003);
  let h: uint64 = 0xCBF29CE484222325;
  let i: int32 = 0;
  while (i < count) {
    const k: uint64 = ChangeUint32ToUint64(i) * 4;
${gen('x', 'sx', 'k')}
${gen('y', 'sy', 'k')}
    let res: float64 = 0.0;
${calls}
    let b: uint64 = Float64ToBits(res);
    if (res != res) {
      b = 0x7FF8000000000000;
    }
    h = (h ^ b) * 0x100000001B3;
    h = h ^ (h >> 32);
    i = i + 1;
  }
  return h;
}
`;

/** image-harness.ts's imageModule with the probes and a root stack after the image (ProbeMathCall calls JavaScript
 * functions, whose arguments go on the root stack), then a heap of `pages` 64 KiB pages less the image */
export function mathModule(pages = 256): ImageModule {
  const m = new RuntimeModule(undefined, { pages, maxPages: pages, start: 0 });
  const image = runtimeImage();
  m.image = image;
  image.tableIndex = n => (m.has(n) ? m.tableIndex(n) : 0);
  compileRtq([...runtimeSources(), { file: 'probes.rtq', source: MATH_PROBES }], m);
  const { datas, end } = image.finish();
  m.datas.push(...datas);
  const base = Math.ceil(end / 8) * 8;
  // a module that collects, as compileWhole's (CTK-JS-005): the image the card table covers, then the root pass
  m.gc.image = { end, objects: image.objects };
  m.memory.rootStack = { base, size: 1 << 16 };
  m.memory.start = base + (1 << 16);
  const { ir, module: shell, names, features } = m.finish();
  keepRoots(ir, m);
  ir.apply(tk.std.verifySSA);
  return { m, image, ir, module: shell, features, names };
}
