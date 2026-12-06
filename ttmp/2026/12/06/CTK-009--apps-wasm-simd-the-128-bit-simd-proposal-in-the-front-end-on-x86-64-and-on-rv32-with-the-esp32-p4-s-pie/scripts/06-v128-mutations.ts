// 06-v128-mutations.ts — CTK-009 S3: do the RV32 SIMD tests catch wrong lowerings? Each mutation replaces one entry
// of the v128 pass's lowering tables (src/rv32/v128.ts: V128_RULES and V128_CASES, exported mutable records) with a
// plausible wrong one, then
//   - runs the differential sweeps of apps/wasm/test/simd-harness.ts on the mutated instruction (a fresh compile of
//     the harness module on the interpreter, the RV32 legalization engine and the RV32 emulator), and
//   - runs the spec scripts that test the instruction on the RV32 legalization engine,
// prints the failure counts and the first failure of each, and restores the entry. No file is changed. A mutation that
// the sweeps do not catch is printed as "NOT CAUGHT BY THE UNIT TESTS"; the spec column shows which mutations the suite
// alone would miss (S1 found two: nearest vs trunc on f64x2, extmul's high vs low half).
// Run from a compiler-toolkit worktree's root:
//   node --conditions=ctk-source --stack-size=4000 <this file>
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const imp = (p: string) => import(pathToFileURL(resolve(root, 'apps/wasm', p)).href);
const { V128_RULES, V128_CASES } = await imp('src/rv32/v128.ts');
const { makeEngines, sweepValues, sweepMemory } = await imp('test/simd-harness.ts');
const { runScript } = await imp('src/spec/runner.ts');
const { rv32Engine } = await imp('src/rv32/engine.ts');

type Table = Record<string, unknown>;
const { unop, binop, shift, test } = V128_RULES as Record<string, Table>;
const cases = V128_CASES as Table;
// [what, table, key, the wrong entry, the instructions the sweeps run, the spec scripts]
const mutations: [string, Table, string, unknown, string[], string[]][] = [
  ['extmul_high as extmul_low (i16x8 from i8x16, signed)', binop, 'i16x8.extmul_high_i8x16_s', binop['i16x8.extmul_low_i8x16_s'], ['i16x8.extmul_high_i8x16_s'], ['simd_i16x8_extmul_i8x16']],
  ['extmul_high as extmul_low (i64x2 from i32x4, unsigned)', binop, 'i64x2.extmul_high_i32x4_u', binop['i64x2.extmul_low_i32x4_u'], ['i64x2.extmul_high_i32x4_u'], ['simd_i64x2_extmul_i32x4']],
  ['f64x2.nearest as trunc', unop, 'f64x2.nearest', unop['f64x2.trunc'], ['f64x2.nearest'], ['simd_f64x2_rounding']],
  ['f32x4.nearest as trunc', unop, 'f32x4.nearest', unop['f32x4.trunc'], ['f32x4.nearest'], ['simd_f32x4_rounding']],
  ['i8x16.add as i32 words (carries cross lanes)', binop, 'i8x16.add', binop['i32x4.add'], ['i8x16.add'], ['simd_i8x16_arith']],
  ['i16x8.sub as i32 words (borrows cross lanes)', binop, 'i16x8.sub', binop['i32x4.sub'], ['i16x8.sub'], ['simd_i16x8_arith']],
  ['i32x4.shr_u as shr_s', shift, 'i32x4.shr_u', shift['i32x4.shr_s'], ['i32x4.shr_u'], ['simd_bit_shift']],
  ['i64x2.shr_s as shr_u', shift, 'i64x2.shr_s', shift['i64x2.shr_u'], ['i64x2.shr_s'], ['simd_bit_shift']],
  ['i8x16.narrow_i16x8_u as _s', binop, 'i8x16.narrow_i16x8_u', binop['i8x16.narrow_i16x8_s'], ['i8x16.narrow_i16x8_u'], ['simd_conversions']],
  ['f32x4.pmin as min', binop, 'f32x4.pmin', binop['f32x4.min'], ['f32x4.pmin'], ['simd_f32x4_pmin_pmax']],
  ['i32x4.trunc_sat_f32x4_u as _s', unop, 'i32x4.trunc_sat_f32x4_u', unop['i32x4.trunc_sat_f32x4_s'], ['i32x4.trunc_sat_f32x4_u'], ['simd_conversions']],
  ['i8x16.bitmask as i16x8.bitmask', test, 'i8x16.bitmask', test['i16x8.bitmask'], ['i8x16.bitmask'], ['simd_boolean']],
  ['i16x8.extadd_pairwise_i8x16_u as _s', unop, 'i16x8.extadd_pairwise_i8x16_u', unop['i16x8.extadd_pairwise_i8x16_s'], ['i16x8.extadd_pairwise_i8x16_u'], ['simd_i16x8_extadd_pairwise_i8x16']],
  ['v128.load_splat as load_zero', cases, 'v128.load_splat', cases['v128.load_zero'], ['v128.load8_splat', 'v128.load16_splat', 'v128.load32_splat', 'v128.load64_splat'], ['simd_load_splat']],
  ['v128.store_lane as store (whole value)', cases, 'v128.store_lane', cases['v128.store'], ['v128.store8_lane', 'v128.store64_lane'], ['simd_store8_lane', 'simd_store64_lane']],
];

let missed = 0;
for (const [what, table, key, wrong, instrs, scripts] of mutations) {
  if (!(key in table) || wrong === undefined) throw new Error(`${what}: no entry ${key} or no replacement`);
  const orig = table[key];
  table[key] = wrong;
  try {
    const es = makeEngines();
    const only = new Set(instrs);
    const sweeps = [sweepValues(es, only), sweepMemory(es, only)];
    const unit = sweeps.reduce((n, s) => n + s.failures.length, 0);
    const calls = sweeps.reduce((n, s) => n + s.calls, 0);
    const first = sweeps.flatMap(s => s.failures)[0] ?? '';
    let spec = 0;
    for (const s of scripts) spec += runScript(s, { suite: 'v2', ...rv32Engine() }).failed;
    if (unit === 0) missed++;
    console.log(`${what}: unit ${unit} failures in ${calls} calls${unit === 0 ? ' NOT CAUGHT BY THE UNIT TESTS' : ''}; spec ${spec} (${scripts.join(' ')})${spec === 0 ? ' (the suite misses it)' : ''}`);
    if (first) console.log(`    ${first.slice(0, 200)}`);
  } finally {
    table[key] = orig;
  }
}
console.log(`${missed} mutations not caught by the unit tests (of ${mutations.length})`);
process.exitCode = missed ? 1 : 0;
