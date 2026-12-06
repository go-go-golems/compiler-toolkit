// 20-x64-simd-mutations.ts — does apps/wasm's test of the x86-64 SIMD lowering (test/simd-x64.test.ts) notice a wrong
// lowering? Each mutation swaps one rule of SIMD_X64 (src/backend/x64/simd.ts) for a plausible wrong one at run time
// (no file is edited), then reruns the spec scripts that test wrote (apps/wasm/out/test-simd-x64-*/, run the test
// first) natively, and counts the failures. A mutation nobody catches is printed as NOT CAUGHT. Run from a
// compiler-toolkit worktree's root:
//   node --conditions=ctk-source --stack-size=4000 <this file> [MUTATION…]
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const wasm = resolve(root, 'apps/wasm');
const imp = (p: string) => import(pathToFileURL(join(wasm, p)).href);
const { SIMD_X64 } = await imp('src/backend/x64/simd.ts');
const { runScriptNative } = await imp('src/spec/native.ts');
const { buildHost } = await imp('src/native/build.ts');
const work = join(wasm, 'out/native');
const host = buildHost(work);

type Emit = (e: any, d: string, a: string[], at: any) => void;
const plain = (ins: string, tied = 0): { tied: number; emit: Emit } => ({ tied, emit: (e, d, a) => e.i(`${ins} ${d}, ${a[tied === 0 ? 1 : 0]}`) });
/** a rule, with its emit wrapped so that some instruction text is changed */
const edit = (name: string, f: (line: string) => string) => {
  const r = SIMD_X64[name];
  return { ...r, emit: (e: any, d: string, a: string[], at: any) => r.emit({ ...e, i: (l: string) => e.i(f(l)) }, d, a, at) };
};

/** mutation → [rule name, wrong rule, the script (test) that should notice] */
const MUTATIONS: Record<string, [string, unknown, string]> = {
  'f64x2.nearest as trunc': ['f64x2.nearest', edit('f64x2.nearest', l => l.replace(/, 8$/, ', 11')), 'lanewise'],
  'f32x4.nearest as trunc': ['f32x4.nearest', edit('f32x4.nearest', l => l.replace(/, 8$/, ', 11')), 'lanewise'],
  'i16x8.extmul_high_s as low': ['i16x8.extmul_high_i8x16_s', SIMD_X64['i16x8.extmul_low_i8x16_s'], 'lanewise'],
  'i32x4.extmul_high_u as low': ['i32x4.extmul_high_i16x8_u', SIMD_X64['i32x4.extmul_low_i16x8_u'], 'lanewise'],
  'i64x2.extmul_high_s as low': ['i64x2.extmul_high_i32x4_s', SIMD_X64['i64x2.extmul_low_i32x4_s'], 'lanewise'],
  'f32x4.min as minps': ['f32x4.min', plain('minps'), 'lanewise'],
  'f64x2.max as maxpd': ['f64x2.max', plain('maxpd'), 'lanewise'],
  'f32x4.pmin not swapped': ['f32x4.pmin', plain('minps'), 'lanewise'],
  'f64x2.pmax not swapped': ['f64x2.pmax', plain('maxpd'), 'lanewise'],
  'swizzle without paddusb': ['i8x16.swizzle', edit('i8x16.swizzle', l => (l.startsWith('paddusb') ? 'nop' : l)), 'lanewise'],
  'q15mulr_sat_s as pmulhrsw': ['i16x8.q15mulr_sat_s', plain('pmulhrsw'), 'lanewise'],
  'i64x2.mul as pmuludq': ['i64x2.mul', plain('pmuludq'), 'lanewise'],
  'popcnt without high nibbles': ['i8x16.popcnt', edit('i8x16.popcnt', l => (l.startsWith('paddb') ? 'nop' : l)), 'lanewise'],
  'i32x4.gt_u as signed': ['i32x4.gt_u', plain('pcmpgtd'), 'lanewise'],
  'i8x16.ge_u as ge_s': ['i8x16.ge_u', SIMD_X64['i8x16.ge_s'], 'lanewise'],
  'i64x2.gt_s by dwords only': ['i64x2.gt_s', plain('pcmpgtd'), 'lanewise'],
  'i32x4.all_true by bytes': ['i32x4.all_true', SIMD_X64['i8x16.all_true'], 'lanewise'],
  'i16x8.bitmask without packing': ['i16x8.bitmask', SIMD_X64['i8x16.bitmask'], 'lanewise'],
  'trunc_sat_f32x4_u as cvttps2dq': ['i32x4.trunc_sat_f32x4_u', { emit: (e: any, d: string, a: string[]) => e.i(`cvttps2dq ${d}, ${a[0]}`) }, 'lanewise'],
  'trunc_sat_f32x4_s without fix-up': ['i32x4.trunc_sat_f32x4_s', { emit: (e: any, d: string, a: string[]) => e.i(`cvttps2dq ${d}, ${a[0]}`) }, 'lanewise'],
  'convert_i32x4_u as signed': ['f32x4.convert_i32x4_u', { emit: (e: any, d: string, a: string[]) => e.i(`cvtdq2ps ${d}, ${a[0]}`) }, 'lanewise'],
  'convert_low_i32x4_u as signed': ['f64x2.convert_low_i32x4_u', { emit: (e: any, d: string, a: string[]) => e.i(`cvtdq2pd ${d}, ${a[0]}`) }, 'lanewise'],
  'trunc_sat_f64x2_u_zero without max 0': ['i32x4.trunc_sat_f64x2_u_zero', edit('i32x4.trunc_sat_f64x2_u_zero', l => (l.startsWith('maxpd') ? 'nop' : l)), 'lanewise'],
  'extadd_pairwise_u as s': ['i32x4.extadd_pairwise_i16x8_u', SIMD_X64['i32x4.extadd_pairwise_i16x8_s'], 'lanewise'],
  'i8x16.shl count unmasked': ['i8x16.shl', edit('i8x16.shl', l => l.replace('and r11d, 7', 'and r11d, 15')), 'shifts'],
  'i32x4.shr_s count unmasked': ['i32x4.shr_s', edit('i32x4.shr_s', l => l.replace('and r11d, 31', 'and r11d, 63')), 'shifts'],
  'i8x16.shl without byte mask': ['i8x16.shl', edit('i8x16.shl', l => (l.startsWith('pand') ? 'nop' : l)), 'shifts'],
  'i8x16.shr_s as shr_u': ['i8x16.shr_s', SIMD_X64['i8x16.shr_u'], 'shifts'],
  'i64x2.shr_s as shr_u': ['i64x2.shr_s', SIMD_X64['i64x2.shr_u'], 'shifts'],
  'f32x4.extract_lane 2 reads lane 1': ['f32x4.extract_lane', edit('f32x4.extract_lane', l => l.replace(/, 2$/, ', 1')), 'lanes'],
  'f32x4.replace_lane to the wrong lane': ['f32x4.replace_lane', edit('f32x4.replace_lane', l => l.replace(/, 32$/, ', 48')), 'lanes'],
  'i8x16.extract_lane_s unsigned': ['i8x16.extract_lane_s', SIMD_X64['i8x16.extract_lane_u'], 'lanes'],
  'shuffle palignr off by one': ['i8x16.shuffle', edit('i8x16.shuffle', l => l.replace(/^palignr (.*), 4$/, 'palignr $1, 5')), 'shuffles'],
  'shuffle shufps wrong order': ['i8x16.shuffle', edit('i8x16.shuffle', l => l.replace(/^shufps (.*), (\d+)$/, (_m, x, k) => `shufps ${x}, ${Number(k) ^ 0x11}`)), 'shuffles'],
};

const only = process.argv.slice(2);
let missed = 0,
  ran = 0;
for (const [label, [name, rule, script]] of Object.entries(MUTATIONS)) {
  if (only.length && !only.includes(label)) continue;
  ran++;
  const saved = SIMD_X64[name];
  SIMD_X64[name] = rule;
  try {
    const dir = join(wasm, `out/test-simd-x64-${script}`);
    const r = await runScriptNative(script, { suite: 'v2', dir, work: join(dir, 'mutant'), libDir: work, host });
    const caught = r.failed > 0;
    if (!caught) missed++;
    console.log(`${caught ? 'caught    ' : 'NOT CAUGHT'} ${label}: ${r.failed} failures in ${script}`);
  } finally {
    SIMD_X64[name] = saved;
  }
}
console.log(`${missed} of ${ran} mutations not caught`);
