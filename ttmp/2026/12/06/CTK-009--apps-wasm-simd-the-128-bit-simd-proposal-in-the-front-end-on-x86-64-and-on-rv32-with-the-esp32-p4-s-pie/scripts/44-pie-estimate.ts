// 44-pie-estimate.ts — CTK-009 S4: what PIE could save on the -msimd128 benchmarks, from the dynamic op mix
// (42-simd-opmix.ts), a cost per op for S3's split and for a PIE lowering, and S3's cycles (07-simd-bench.ts --out).
//
//   node --conditions=ctk-source 44-pie-estimate.ts S3.json OPMIX.json... [--costs]
//
// The cost of an op is in P4 cycles on its hot path, without the bounds check (the same in both forms).
//   split: the instructions S3 emits for it (43-split-costs.ts), less ABI moves and constants a loop hoists
//          (extract_lane, replace_lane, splat, word-granular shuffles are register renaming: 0).
//   pie:   the PIE sequence below at 1 cycle per instruction, as measured (40-pie-probe.ts time), with no stall:
//          optimistic, since a PIE load or movi.32.a followed by its use stalls 1 cycle.
// Two estimates:
//   A  "integer v128 in q registers": every integer op takes its PIE form (better or worse), f64x2 ops and the loads,
//      stores and splats of benchmarks whose vectors are f64x2 (matmul, nbody, jacobi2d) stay split. Lane moves
//      (extract/replace_lane, splat) are the conversions between the two forms and are costed; calls are not.
//   U  an upper bound: every op takes the cheaper of its two forms and moving a value between them is free.
// The estimated cycles of a SIMD build are S3's split cycles minus the saving, scaled from the op mix's n to S3's.
import { readFileSync } from 'node:fs';

interface Cost { split: number; pie: number | null; how: string }
const C: Record<string, Cost> = {
  'i32x4.add': { split: 4, pie: 7, how: 'notq t,a; vadd.u32 s,a,b; vcmp.gt.u32 m,b,t; vsub.u32 d,b,t; vssubs.u32 d,d,one; vsub.u32 s,s,m; orq (PIE adds saturate)' },
  'i32x4.sub': { split: 4, pie: 7, how: 'notq t,b; vadd.u32 d,a,t; vsadds.u32 d,d,one; vsub.u32 s,a,b; vcmp.gt.u32 m,b,a; andq d,d,m; orq' },
  'i32x4.mul': { split: 4, pie: 16, how: 'no wrapping 32-bit multiply: 8 movi.32.a, 4 mul, 4 movi.32.q' },
  'i32x4.extract_lane': { split: 0, pie: 1, how: 'movi.32.a' },
  'i32x4.replace_lane': { split: 0, pie: 1, how: 'movi.32.q' },
  'i32x4.splat': { split: 0, pie: 2, how: 'zero.q; vsadds.s32' },
  'i8x16.splat': { split: 2, pie: 2, how: 'zero.q; vsadds.s8 (split: andi, mul by 0x01010101)' },
  'v128.const': { split: 4, pie: 1, how: 'zero.q or vld from a pool whose base is in a register (split: 4 li); both 0 when hoisted' },
  'v128.load': { split: 4, pie: 3, how: 'ld.128.usar.ip; vld.128.ip; src.q (the address may be unaligned)' },
  'v128.store': { split: 4, pie: 1, how: 'vst.128.ip (stores are exact at any address)' },
  'i32x4.load_zero': { split: 1, pie: 3, how: 'lw; zero.q; movi.32.q' },
  'i8x16.load_lane': { split: 4, pie: 2, how: 'lbu; movi.8.q (split: lbu, andi/slli, and, or)' },
  'i8x16.load_splat': { split: 2, pie: 1, how: 'vldbc.8.ip (split: lbu, mul)' },
  'i32x4.store_lane': { split: 1, pie: 2, how: 'movi.32.a; sw' },
  'i16x8.extend_low_i8x16_u': { split: 20, pie: 1, how: 'vext.u8' },
  'i32x4.extend_low_i16x8_u': { split: 6, pie: 1, how: 'vext.u16' },
  'v128.and': { split: 4, pie: 1, how: 'andq' },
  'v128.or': { split: 4, pie: 1, how: 'orq' },
  'v128.xor': { split: 4, pie: 1, how: 'xorq' },
  'v128.bitselect': { split: 12, pie: 3, how: 'xorq; andq; xorq' },
  'i32x4.eq': { split: 12, pie: 1, how: 'vcmp.eq.s32' },
  'i32x4.gt_u': { split: 8, pie: 1, how: 'vcmp.gt.u32' },
  'i32x4.le_u': { split: 12, pie: 2, how: 'vcmp.gt.u32; notq' },
  'i32x4.shl': { split: 4, pie: 2, how: 'movx.w.sar; vsl.32' },
  'i32x4.shr_u': { split: 4, pie: 2, how: 'movx.w.sar; vsr.u32' },
  'i16x8.narrow_i32x4_u': { split: 30, pie: 3, how: 'vsat.s32 x2 ... vunzip.16 (24 executions in all)' },
  'i8x16.narrow_i16x8_u': { split: 30, pie: 3, how: 'vsat.s16 x2 ... vunzip.8' },
  'f64x2.add': { split: 39, pie: null, how: 'no floating point in PIE' },
  'f64x2.sub': { split: 39, pie: null, how: '' },
  'f64x2.mul': { split: 39, pie: null, how: '' },
  'f64x2.div': { split: 39, pie: null, how: '' },
  'f64x2.splat': { split: 0, pie: null, how: '' },
  'f64x2.extract_lane': { split: 0, pie: null, how: '' },
  'f64x2.convert_low_i32x4_u': { split: 25, pie: null, how: '' },
  'i64x2.extract_lane': { split: 0, pie: null, how: '' },
  'i64x2.load_splat': { split: 2, pie: null, how: 'f64 data' },
};
/** shuffles: word-granular ones are renaming in the split; PIE needs a byte shift (src.q with SAR_BYTES set) */
function costOf(op: string): Cost {
  if (op.startsWith('i8x16.shuffle ')) {
    const l = op.slice(14).split(',').map(Number);
    const words = l.every((x, i) => (i % 4 === 0 ? x % 4 === 0 : x === l[i - 1]! + 1));
    // a 16-byte window of {b:a} (src.q qd, qa, qb) or a rotation of one source (src.q qd, qa, qa)
    const rot = l.every((x, i) => x === l[0]! + i) || l.every((x, i) => x === (l[0]! & 16) + (((l[0]! & 15) + i) & 15));
    return words ? { split: 0, pie: rot ? 2 : 4, how: rot ? 'movx.w.sar.bytes; src.q' : 'two byte shifts and a merge' } : { split: 48, pie: 4, how: 'byte shuffle' };
  }
  const c = C[op];
  if (!c) throw new Error(`no cost for ${op}`);
  return c;
}
const F64 = new Set(['matmul', 'nbody', 'jacobi2d']);
const STAYS = new Set(['v128.load', 'v128.store', 'v128.const', 'i8x16.splat']);

const argv = process.argv.slice(2);
const s3 = JSON.parse(readFileSync(argv[0]!, 'utf8')) as { name: string; n: number; scalar: { cycles: number }; simd: { cycles: number } }[];
const mixes = argv.slice(1).filter(a => !a.startsWith('--')).flatMap(f => JSON.parse(readFileSync(f, 'utf8')) as { name: string; n: number; cycles: number; ops: Record<string, number> }[]);
if (argv.includes('--costs')) {
  const all = new Set(mixes.flatMap(m => Object.keys(m.ops)));
  for (const op of [...all].sort()) {
    const c = costOf(op);
    console.log(`| ${op} | ${c.split} | ${c.pie ?? '-'} | ${c.how} |`);
  }
}
let gS = 0, gA = 0, gU = 0, k = 0;
console.log('| benchmark | SIMD ops run (mix n) | split cycles (mix n) | A saving | U saving | scalar (S3 n) | split | A | U |');
console.log('|---|---|---|---|---|---|---|---|---|');
for (const m of mixes.sort((a, b) => s3.findIndex(r => r.name === a.name) - s3.findIndex(r => r.name === b.name))) {
  let a = 0, u = 0, ops = 0;
  for (const [op, n] of Object.entries(m.ops)) {
    const c = costOf(op);
    ops += n;
    if (c.pie === null) continue;
    u += n * Math.max(0, c.split - c.pie);
    if (!(F64.has(m.name) && STAYS.has(op))) a += n * (c.split - c.pie);
  }
  const r = s3.find(x => x.name === m.name)!;
  const fa = a / m.cycles, fu = u / m.cycles;
  const split = r.simd.cycles / r.scalar.cycles, ea = (r.simd.cycles * (1 - fa)) / r.scalar.cycles, eu = (r.simd.cycles * (1 - fu)) / r.scalar.cycles;
  gS += Math.log(split); gA += Math.log(ea); gU += Math.log(eu); k++;
  console.log(`| ${m.name} | ${ops} (${m.n}) | ${m.cycles} | ${(100 * fa).toFixed(2)}% | ${(100 * fu).toFixed(2)}% | ${r.scalar.cycles} (${r.n}) | ${split.toFixed(3)} | ${ea.toFixed(3)} | ${eu.toFixed(3)} |`);
}
console.log(`geomean over ${k}, cycles relative to the scalar build: split ${Math.exp(gS / k).toFixed(3)}, A ${Math.exp(gA / k).toFixed(3)}, U ${Math.exp(gU / k).toFixed(3)}`);
