// 03-simd-mutations.ts — does the spec runner catch wrong SIMD semantics? Each mutation replaces one entry of
// simd.ts's tables (exported, mutable records) with a plausible wrong version, runs the scripts that should notice,
// prints the failure count and the first failure, and restores the entry. No file is changed. A mutation that
// no script notices is printed as "NOT CAUGHT"; two are expected (`suiteGap`): the suite's operands cannot tell them
// apart (f64x2.nearest is only tested on values where trunc agrees; every extmul test has uniform lanes, so the low and
// high halves are equal). The unit tests (apps/wasm/test/simd.test.ts) cover those two. Run from a compiler-toolkit worktree's root:
//   node --conditions=ctk-source --stack-size=4000 <this file>
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const imp = (p: string) => import(pathToFileURL(resolve(root, 'apps/wasm/src', p)).href);
const { runScript } = await imp('spec/runner.ts');
const S = await imp('simd.ts');
const { f32 } = await imp('numeric.ts');

type Table = Record<string, (...a: any[]) => any>;
const suiteGap = new Set(['f64x2.nearest', 'i32x4.extmul_high_i16x8_s']);
const mutations: [what: string, table: Table, key: string, wrong: (orig: any) => any, scripts: string[]][] = [
  ['add_sat_s without saturation', S.SIMD_BINARY, 'i8x16.add_sat_s', () => S.SIMD_BINARY['i8x16.add'], ['simd_i8x16_sat_arith']],
  ['pmin as min', S.SIMD_BINARY, 'f32x4.pmin', () => S.SIMD_BINARY['f32x4.min'], ['simd_f32x4_pmin_pmax']],
  [
    'f32x4.add: a NaN result without the quiet bit',
    S.SIMD_BINARY,
    'f32x4.add',
    orig => (a: any, b: any) => S.fromLanes('f32x4', S.lanes(orig(a, b), 'f32x4').map((x: number) => ((x & 0x7fffffff) > 0x7f800000 ? 0x7f800001 : x))),
    ['simd_f32x4_arith'],
  ],
  [
    'f32x4.min ignoring -0 and NaN',
    S.SIMD_BINARY,
    'f32x4.min',
    () => (a: any, b: any) => {
      const x = S.lanes(a, 'f32x4'), y = S.lanes(b, 'f32x4');
      return S.fromLanes('f32x4', x.map((xi: number, i: number) => (f32(xi) <= f32(y[i]) ? xi : y[i])));
    },
    ['simd_f32x4'],
  ],
  [
    'i32x4.shl: a count of 32 or more shifts everything out',
    S.SIMD_SHIFT,
    'i32x4.shl',
    orig => (a: any, n: number) => ((n >>> 0) >= 32 ? S.V128_ZERO : orig(a, n)),
    ['simd_bit_shift'],
  ],
  ['f64x2.nearest as trunc', S.SIMD_UNARY, 'f64x2.nearest', () => S.SIMD_UNARY['f64x2.trunc'], ['simd_f64x2_rounding']],
  ['i64x2.bitmask with the bits swapped', S.SIMD_TEST, 'i64x2.bitmask', orig => (a: any) => ((orig(a) & 1) << 1) | ((orig(a) >> 1) & 1), ['simd_boolean']],
  ['q15mulr_sat_s without saturation', S.SIMD_BINARY, 'i16x8.q15mulr_sat_s', () => (a: any, b: any) => {
    const x = S.lanes(a, 'i16x8'), y = S.lanes(b, 'i16x8');
    return S.fromLanes('i16x8', x.map((xi: number, i: number) => (xi * y[i] + 0x4000) >> 15));
  }, ['simd_i16x8_q15mulr_sat_s']],
  [
    'trunc_sat_f32x4_s wrapping instead of saturating',
    S.SIMD_UNARY,
    'i32x4.trunc_sat_f32x4_s',
    () => (a: any) => S.fromLanes('i32x4', S.lanes(a, 'f32x4').map((x: number) => (Number.isNaN(f32(x)) ? 0 : Math.trunc(f32(x)) | 0))),
    ['simd_i32x4_trunc_sat_f32x4'],
  ],
  ['narrow_u reading its operands unsigned', S.SIMD_BINARY, 'i8x16.narrow_i16x8_u', () => (a: any, b: any) =>
    S.fromLanes('i8x16', [...S.lanes(a, 'i16x8', false), ...S.lanes(b, 'i16x8', false)].map((x: number) => Math.min(x, 255))), ['simd_conversions']],
  ['extmul_high as extmul_low', S.SIMD_BINARY, 'i32x4.extmul_high_i16x8_s', () => S.SIMD_BINARY['i32x4.extmul_low_i16x8_s'], ['simd_i32x4_extmul_i16x8']],
  ['i8x16.abs saturating -128 to 127', S.SIMD_UNARY, 'i8x16.abs', orig => (a: any) =>
    S.fromLanes('i8x16', S.lanes(orig(a), 'i8x16').map((x: number) => (x === -128 ? 127 : x))), ['simd_i8x16_arith2']],
];

let notCaught = 0;
for (const [what, table, key, wrong, scripts] of mutations) {
  const orig = table[key];
  if (!orig) throw new Error(`no ${key}`);
  table[key] = wrong(orig);
  let failed = 0;
  let first = '';
  try {
    for (const s of scripts) {
      const r = runScript(s, { suite: 'v2' });
      failed += r.failed;
      first ||= r.failures[0] ?? '';
    }
  } finally {
    table[key] = orig;
  }
  if (!failed && !suiteGap.has(key)) notCaught++;
  console.log(`${failed ? 'caught' : suiteGap.has(key) ? 'not caught (a gap of the suite, expected)' : 'NOT CAUGHT'}: ${what} (${key}): ${failed} failures in ${scripts.join(' ')}`);
  if (first) console.log(`    ${first.split('\n')[0].slice(0, 220)}`);
}
console.log(`${notCaught} mutations not caught that should be (of ${mutations.length}; ${suiteGap.size} are gaps of the suite)`);
process.exitCode = notCaught ? 1 : 0;
