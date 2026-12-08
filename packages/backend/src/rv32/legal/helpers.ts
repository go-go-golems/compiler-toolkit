// helpers.ts — the routines a legalized function calls for what RV32IMAFC has no instruction for: f64 arithmetic,
// comparisons and conversions (libgcc's soft-float), 64-bit division and bit counts (libgcc), and f64 sqrt and
// rounding (libm). The
// legalized IR calls one with the `helper` op (`helper(args…) {sym, ty}`); the firmware links the real routines, and
// the RV32 backend calls them with ilp32f's convention.
//
// Each entry's `fn` computes the result on Wasm values (numeric.ts: i64 a BigInt, f64 bits a BigInt, f32 bits and i32
// numbers). The `helper` op's eval converts its arguments from whatever the current stage of legalization has (a
// BigInt, or two words) and its result to what its `ty` asks for.
//
// What the evals promise, and what is checked later on the emulator and the board:
//   - f64 arithmetic gives IEEE double results; a NaN result is the canonical NaN (what RISC-V's soft-fp configuration
//     returns, and always valid in Wasm);
//   - comparisons follow libgcc's soft-fp return values: __eqdf2/__nedf2 0 when equal and 1 otherwise (unordered
//     too); __ltdf2/__ledf2 -1, 0, 1, and 2 when unordered; __gtdf2/__gedf2 -1, 0, 1, and -2 when unordered;
//     __unorddf2 1 when an operand is a NaN. The expansions only test the sign (or zero), which is libgcc's documented
//     contract;
//   - conversions to integers truncate toward zero; for a NaN or an out-of-range input (which the expansions never
//     pass, they check first) the evals saturate instead of failing, so a helper never throws and may be computed
//     speculatively;
//   - 64-bit division by zero (also never passed) gives -1 for the quotient and the dividend for the remainder, as
//     RISC-V's div and rem do.

import { BINARY, UNARY, f64 } from '@go-go-golems/ctk-mid';
import { hi32, join, lo32 } from './boundary.ts';

export type HelperType = 'i32' | 'i64' | 'f32' | 'f64';
export interface Helper {
  lib: 'libgcc' | 'libm';
  params: HelperType[];
  result: HelperType;
  fn: (...a: any[]) => unknown;
}

const u64 = (x: bigint): bigint => BigInt.asUintN(64, x);
const i64 = (x: bigint): bigint => BigInt.asIntN(64, x);

// comparisons: libgcc soft-fp's return values
const cmp = (a: bigint, b: bigint, unordered: number): number => {
  const x = f64(a),
    y = f64(b);
  if (x !== x || y !== y) return unordered;
  return x < y ? -1 : x > y ? 1 : 0;
};
const eqdf2 = (a: bigint, b: bigint) => {
  const x = f64(a),
    y = f64(b);
  return x === y ? 0 : 1;
};

const gcc = (params: HelperType[], result: HelperType, fn: (...a: any[]) => unknown): Helper => ({ lib: 'libgcc', params, result, fn });
const m = (fn: (...a: any[]) => unknown): Helper => ({ lib: 'libm', params: ['f64'], result: 'f64', fn });
const U = UNARY as Record<string, (a: any) => any>;
const B = BINARY as Record<string, (a: any, b: any) => any>;

/** every helper the legalized IR may call, by its symbol */
export const HELPERS: Record<string, Helper> = {
  // 64-bit integer division (the expansions check for zero and for INT64_MIN / -1 first)
  __divdi3: gcc(['i64', 'i64'], 'i64', (a: bigint, b: bigint) => (b === 0n ? -1n : i64(a / b))),
  __udivdi3: gcc(['i64', 'i64'], 'i64', (a: bigint, b: bigint) => (b === 0n ? -1n : i64(u64(a) / u64(b)))),
  __moddi3: gcc(['i64', 'i64'], 'i64', (a: bigint, b: bigint) => (b === 0n ? a : a % b)),
  __umoddi3: gcc(['i64', 'i64'], 'i64', (a: bigint, b: bigint) => (b === 0n ? a : i64(u64(a) % u64(b)))),

  // bit counts: RV32IMAFC has no Zbb (ESP-IDF's -march for the P4). libgcc leaves clz and ctz of 0 undefined; the
  // expansions test for 0 first, and the evals give 32 so that they never fail
  __clzsi2: gcc(['i32'], 'i32', U['i32.clz']),
  __ctzsi2: gcc(['i32'], 'i32', U['i32.ctz']),
  __popcountsi2: gcc(['i32'], 'i32', U['i32.popcnt']),

  // f64 arithmetic
  __adddf3: gcc(['f64', 'f64'], 'f64', B['f64.add']),
  __subdf3: gcc(['f64', 'f64'], 'f64', B['f64.sub']),
  __muldf3: gcc(['f64', 'f64'], 'f64', B['f64.mul']),
  __divdf3: gcc(['f64', 'f64'], 'f64', B['f64.div']),

  // f64 comparisons
  __eqdf2: gcc(['f64', 'f64'], 'i32', eqdf2),
  __nedf2: gcc(['f64', 'f64'], 'i32', eqdf2),
  __ltdf2: gcc(['f64', 'f64'], 'i32', (a: bigint, b: bigint) => cmp(a, b, 2)),
  __ledf2: gcc(['f64', 'f64'], 'i32', (a: bigint, b: bigint) => cmp(a, b, 2)),
  __gtdf2: gcc(['f64', 'f64'], 'i32', (a: bigint, b: bigint) => cmp(a, b, -2)),
  __gedf2: gcc(['f64', 'f64'], 'i32', (a: bigint, b: bigint) => cmp(a, b, -2)),
  __unorddf2: gcc(['f64', 'f64'], 'i32', (a: bigint, b: bigint) => (f64(a) !== f64(a) || f64(b) !== f64(b) ? 1 : 0)),

  // conversions between f64 and f32
  __extendsfdf2: gcc(['f32'], 'f64', U['f64.promote_f32']),
  __truncdfsf2: gcc(['f64'], 'f32', U['f32.demote_f64']),
  // f64 to and from i32
  __fixdfsi: gcc(['f64'], 'i32', U['i32.trunc_sat_f64_s']),
  __fixunsdfsi: gcc(['f64'], 'i32', U['i32.trunc_sat_f64_u']),
  __floatsidf: gcc(['i32'], 'f64', U['f64.convert_i32_s']),
  __floatunsidf: gcc(['i32'], 'f64', U['f64.convert_i32_u']),
  // f64 to and from i64
  __fixdfdi: gcc(['f64'], 'i64', U['i64.trunc_sat_f64_s']),
  __fixunsdfdi: gcc(['f64'], 'i64', U['i64.trunc_sat_f64_u']),
  __floatdidf: gcc(['i64'], 'f64', U['f64.convert_i64_s']),
  __floatundidf: gcc(['i64'], 'f64', U['f64.convert_i64_u']),
  // f32 to and from i64
  __fixsfdi: gcc(['f32'], 'i64', U['i64.trunc_sat_f32_s']),
  __fixunssfdi: gcc(['f32'], 'i64', U['i64.trunc_sat_f32_u']),
  __floatdisf: gcc(['i64'], 'f32', U['f32.convert_i64_s']),
  __floatundisf: gcc(['i64'], 'f32', U['f32.convert_i64_u']),

  // libm: square root and rounding to an integral value (nearbyint rounds to nearest, ties to even, in the default mode)
  sqrt: m(U['f64.sqrt']),
  floor: m(U['f64.floor']),
  ceil: m(U['f64.ceil']),
  trunc: m(U['f64.trunc']),
  nearbyint: m(U['f64.nearest']),
};

const wide = (t: string): boolean => t === 'i64' || t === 'f64';

/**
 * The `helper` op's eval: the arguments as they are at this stage (a 64-bit parameter is a BigInt before its type is
 * split and two words after), the result as `ty` says (one value, or two words for a split 64-bit result).
 */
export function callHelper(name: string, ty: string, args: readonly unknown[]): unknown {
  const h = HELPERS[name];
  if (!h) throw new Error(`no helper ${name}`);
  const vals: unknown[] = [];
  let k = 0;
  for (const t of h.params) {
    if (wide(t) && typeof args[k] !== 'bigint') {
      vals.push(join(t, args[k] as number, args[k + 1] as number));
      k += 2;
    } else if (wide(t)) vals.push(t === 'i64' ? i64(args[k++] as bigint) : u64(args[k++] as bigint));
    else vals.push(args[k++]);
  }
  if (k !== args.length) throw new Error(`helper ${name}: ${args.length} arguments for (${h.params.join(', ')})`);
  const r = h.fn(...vals);
  return ty.includes(',') ? [lo32(r as bigint), hi32(r as bigint)] : r;
}
