// i64.ts — the i64 pass: every i64 value becomes two i32 values (lo, hi), every i64 op a sequence of i32 ops, target
// ops and helper calls. The engine (split.ts) does parameters, calls, select, constants, globals and 8-byte loads and
// stores; the cases here do the arithmetic. Sequences follow the design doc's section 4.3 (the reference doc in CTK-007
// lists each with its RV32 instruction count).
//
// f64 is still one value in this pass. The ops that mix i64 and f64 become helper calls whose f64 side the f64 pass
// splits later (convert, trunc), or the bridges f64.split / f64.join (reinterpret).

import type { AnyBuilder, AnyValue } from '@go-go-golems/compiler-toolkit';
import { f64bits } from '@go-go-golems/ctk-mid';
import { helperCall, k32, splitPass } from './split.ts';
import type { Case, Cx } from './split.ts';

const OVERFLOW = 'integer overflow';
const DIV0 = 'integer divide by zero';
const INVALID = 'invalid conversion to integer';
const MIN = -0x80000000;

/** an i32 op */
const I = (b: AnyBuilder, op: string, ...a: AnyValue[]): AnyValue => b[`i32.${op}`](...a);
type Pair = [AnyValue, AnyValue];

const bin = (f: (b: AnyBuilder, a: Pair, c: Pair) => AnyValue[]): Case => (v, b, cx) => f(b, cx.pair(v.arg(0)), cx.pair(v.arg(1)));
/** whether hi is lo's sign word (i64.extend_i32_s's pair: hi = lo >> 31, arithmetic) */
const sext32 = (lo: AnyValue, hi: AnyValue): boolean =>
  hi.is('i32.shr_s') && hi.arg(0) === lo && hi.arg(1).is('i32.const') && (hi.arg(1).attrs.value & 31) === 31;
/** whether a word is the constant 0 (i64.extend_i32_u's high word) */
const zero = (x: AnyValue): boolean => x.is('i32.const') && (x.attrs.value | 0) === 0;

// ------------------------------------------------------------------ shifts and rotations
/** the shift count of a source i64 shift: a constant (0-63) if the count is an i64.const, else null */
const constCount = (x: AnyValue): number | null => (x.is('i64.const') ? Number(BigInt.asUintN(6, x.attrs.value)) : null);

function shlK(b: AnyBuilder, [lo, hi]: Pair, k: number): AnyValue[] {
  if (k === 0) return [lo, hi];
  if (k >= 32) return [k32(b, 0), k === 32 ? lo : I(b, 'shl', lo, k32(b, k - 32))];
  return [I(b, 'shl', lo, k32(b, k)), I(b, 'or', I(b, 'shl', hi, k32(b, k)), I(b, 'shr_u', lo, k32(b, 32 - k)))];
}
function shrK(b: AnyBuilder, [lo, hi]: Pair, k: number, signed: boolean): AnyValue[] {
  if (k === 0) return [lo, hi];
  const sr = signed ? 'shr_s' : 'shr_u';
  if (k >= 32)
    return [k === 32 ? hi : I(b, sr, hi, k32(b, k - 32)), signed ? I(b, 'shr_s', hi, k32(b, 31)) : k32(b, 0)];
  return [I(b, 'or', I(b, 'shr_u', lo, k32(b, k)), I(b, 'shl', hi, k32(b, 32 - k))), I(b, sr, hi, k32(b, k))];
}
function rotK(b: AnyBuilder, [lo, hi]: Pair, k: number, left: boolean): AnyValue[] {
  k = left ? k : (64 - k) & 63; // rotr by k is rotl by 64 - k
  if (k >= 32) {
    [lo, hi] = [hi, lo];
    k -= 32;
  }
  if (k === 0) return [lo, hi];
  return [
    I(b, 'or', I(b, 'shl', lo, k32(b, k)), I(b, 'shr_u', hi, k32(b, 32 - k))),
    I(b, 'or', I(b, 'shl', hi, k32(b, k)), I(b, 'shr_u', lo, k32(b, 32 - k))),
  ];
}

// By a variable count n (the low word of the count; i32 shifts take it modulo 32, as RISC-V's sll/srl/sra do):
// `big` is bit 5 of n, and the word that crosses from one half to the other is shifted by 32 - n as
// (x >>> 1) >>> (n ^ 31), which is 0, not x, when n is 0 or 32.
function shlVar(b: AnyBuilder, [lo, hi]: Pair, n: AnyValue): AnyValue[] {
  const big = I(b, 'and', n, k32(b, 32));
  const sl = I(b, 'shl', lo, n);
  const hs = I(b, 'or', I(b, 'shl', hi, n), I(b, 'shr_u', I(b, 'shr_u', lo, k32(b, 1)), I(b, 'xor', n, k32(b, 31))));
  return [b.select(k32(b, 0), sl, big), b.select(sl, hs, big)];
}
function shrVar(b: AnyBuilder, [lo, hi]: Pair, n: AnyValue, signed: boolean): AnyValue[] {
  const big = I(b, 'and', n, k32(b, 32));
  const sh = I(b, signed ? 'shr_s' : 'shr_u', hi, n);
  const ls = I(b, 'or', I(b, 'shr_u', lo, n), I(b, 'shl', I(b, 'shl', hi, k32(b, 1)), I(b, 'xor', n, k32(b, 31))));
  return [b.select(sh, ls, big), b.select(signed ? I(b, 'shr_s', hi, k32(b, 31)) : k32(b, 0), sh, big)];
}
function rotVar(b: AnyBuilder, [lo, hi]: Pair, n: AnyValue, left: boolean): AnyValue[] {
  const big = I(b, 'and', n, k32(b, 32));
  // a rotation by 32 or more swaps the halves first, then rotates by n mod 32
  const x = b.select(hi, lo, big),
    y = b.select(lo, hi, big);
  const m = I(b, 'xor', n, k32(b, 31));
  if (left)
    return [
      I(b, 'or', I(b, 'shl', x, n), I(b, 'shr_u', I(b, 'shr_u', y, k32(b, 1)), m)),
      I(b, 'or', I(b, 'shl', y, n), I(b, 'shr_u', I(b, 'shr_u', x, k32(b, 1)), m)),
    ];
  return [
    I(b, 'or', I(b, 'shr_u', x, n), I(b, 'shl', I(b, 'shl', y, k32(b, 1)), m)),
    I(b, 'or', I(b, 'shr_u', y, n), I(b, 'shl', I(b, 'shl', x, k32(b, 1)), m)),
  ];
}
const shift =
  (kind: 'shl' | 'shr_s' | 'shr_u' | 'rotl' | 'rotr'): Case =>
  (v, b, cx) => {
    const a = cx.pair(v.arg(0));
    const k = constCount(v.arg(1));
    if (k !== null) {
      if (kind === 'shl') return shlK(b, a, k);
      if (kind === 'shr_s' || kind === 'shr_u') return shrK(b, a, k, kind === 'shr_s');
      return rotK(b, a, k, kind === 'rotl');
    }
    const n = cx.pair(v.arg(1))[0];
    if (kind === 'shl') return shlVar(b, a, n);
    if (kind === 'shr_s' || kind === 'shr_u') return shrVar(b, a, n, kind === 'shr_s');
    return rotVar(b, a, n, kind === 'rotl');
  };

// ------------------------------------------------------------------ comparisons
/** a op c: the high words decide (strictly, signed or not), and the low words (unsigned) when the high words are equal */
const compare = (hiOp: string, loOp: string): Case =>
  bin((b, [al, ah], [cl, ch]) => [I(b, 'or', I(b, hiOp, ah, ch), I(b, 'and', I(b, 'eq', ah, ch), I(b, loOp, al, cl)))]);
const xorOr = (b: AnyBuilder, [al, ah]: Pair, [cl, ch]: Pair) => I(b, 'or', I(b, 'xor', al, cl), I(b, 'xor', ah, ch));

// ------------------------------------------------------------------ division
const divrem = (helper: string, overflowCheck: boolean): Case =>
  bin((b, [al, ah], [cl, ch]) => {
    b.trap_if(I(b, 'eqz', I(b, 'or', cl, ch)), { msg: DIV0 });
    if (overflowCheck) {
      const aMin = I(b, 'and', I(b, 'eqz', al), I(b, 'eq', ah, k32(b, MIN)));
      const cMinus1 = I(b, 'eq', I(b, 'and', cl, ch), k32(b, -1));
      b.trap_if(I(b, 'and', aMin, cMinus1), { msg: OVERFLOW });
    }
    return helperCall(b, helper, [al, ah, cl, ch], ['i32', 'i32']);
  });

// ------------------------------------------------------------------ float to i64, i64 to float
// The float side is f32 (in hardware) or f64 (one value until the f64 pass splits it); the checks use that type's
// Wasm comparisons, which the f32 and f64 passes legalize in turn.
type F = 'f32' | 'f64';
const fconst = (b: AnyBuilder, t: F, x: number): AnyValue =>
  t === 'f32' ? b['f32.const']({ bits: new Uint32Array(new Float32Array([x]).buffer)[0] }) : b['f64.const']({ bits: f64bits(x) });
const F = (b: AnyBuilder, t: F, op: string, x: AnyValue, y: AnyValue): AnyValue => b[`${t}.${op}`](x, y);
const fix = (t: F, unsigned: boolean) => `__fix${unsigned ? 'uns' : ''}${t === 'f32' ? 'sf' : 'df'}di`;
const TWO63 = 2 ** 63,
  TWO64 = 2 ** 64;

/** iNN.trunc_fMM_s/u to i64: NaN traps "invalid conversion", out of range "integer overflow", then the helper */
const truncTo64 =
  (t: F, unsigned: boolean): Case =>
  (v, b, cx) => {
    const x = cx.one(v.arg(0));
    b.trap_if(F(b, t, 'ne', x, x), { msg: INVALID });
    const out = unsigned
      ? I(b, 'or', F(b, t, 'le', x, fconst(b, t, -1)), F(b, t, 'ge', x, fconst(b, t, TWO64)))
      : I(b, 'or', F(b, t, 'lt', x, fconst(b, t, -TWO63)), F(b, t, 'ge', x, fconst(b, t, TWO63)));
    b.trap_if(out, { msg: OVERFLOW });
    return helperCall(b, fix(t, unsigned), [x], ['i32', 'i32']);
  };
/** iNN.trunc_sat_fMM_s/u to i64: NaN gives 0, out of range the nearest bound, else the helper */
const truncSatTo64 =
  (t: F, unsigned: boolean): Case =>
  (v, b, cx) => {
    const x = cx.one(v.arg(0));
    const [rl, rh] = helperCall(b, fix(t, unsigned), [x], ['i32', 'i32']);
    const sel = (a: AnyValue, c: AnyValue, cond: AnyValue) => b.select(a, c, cond);
    if (unsigned) {
      const zero = I(b, 'or', F(b, t, 'ne', x, x), F(b, t, 'le', x, fconst(b, t, 0)));
      const over = F(b, t, 'ge', x, fconst(b, t, TWO64));
      return [sel(k32(b, -1), sel(k32(b, 0), rl, zero), over), sel(k32(b, -1), sel(k32(b, 0), rh, zero), over)];
    }
    const nan = F(b, t, 'ne', x, x);
    const under = F(b, t, 'lt', x, fconst(b, t, -TWO63));
    const over = F(b, t, 'ge', x, fconst(b, t, TWO63));
    const lo = sel(k32(b, -1), sel(k32(b, 0), rl, under), over);
    const hi = sel(k32(b, 0x7fffffff), sel(k32(b, MIN), rh, under), over);
    return [sel(k32(b, 0), lo, nan), sel(k32(b, 0), hi, nan)];
  };
const convertFrom64 =
  (t: F, unsigned: boolean): Case =>
  (v, b, cx) =>
    helperCall(b, `__float${unsigned ? 'un' : ''}di${t === 'f32' ? 'sf' : 'df'}`, cx.pair(v.arg(0)), [t]);

// ------------------------------------------------------------------ narrow loads and stores
const loadNarrow =
  (op: string, signed: boolean): Case =>
  (v, b, cx) => {
    const x = b[op](cx.one(v.arg(0)), { offset: v.attrs.offset, align: v.attrs.align });
    return [x, signed ? I(b, 'shr_s', x, k32(b, 31)) : k32(b, 0)];
  };
const storeNarrow =
  (op: string): Case =>
  (v, b, cx) => {
    b[op](cx.one(v.arg(0)), cx.pair(v.arg(1))[0], { offset: v.attrs.offset, align: v.attrs.align });
    return [];
  };

const signExt = (op: string | null): Case => (v, b, cx) => {
  const [lo] = cx.pair(v.arg(0));
  const x = op ? I(b, op, lo) : lo;
  return [x, I(b, 'shr_s', x, k32(b, 31))];
};

export const I64_CASES: Record<string, Case> = {
  'i64.add': bin((b, [al, ah], [cl, ch]) => {
    const lo = I(b, 'add', al, cl);
    return [lo, I(b, 'add', I(b, 'add', ah, ch), I(b, 'lt_u', lo, al))];
  }),
  'i64.sub': bin((b, [al, ah], [cl, ch]) => {
    const borrow = I(b, 'lt_u', al, cl);
    return [I(b, 'sub', al, cl), I(b, 'sub', I(b, 'sub', ah, ch), borrow)];
  }),
  'i64.mul': bin((b, [al, ah], [cl, ch]) => {
    // two sign-extended words (Doom's FixedMul: (int64_t)a * b >> 16): the high word is mulh's, one instruction instead
    // of three multiplies and two adds; two zero-extended ones, mulhu's
    if (sext32(al, ah) && sext32(cl, ch)) return [I(b, 'mul', al, cl), b['rv.mulh'](al, cl)];
    if (zero(ah) && zero(ch)) return [I(b, 'mul', al, cl), b['rv.mulhu'](al, cl)];
    const cross = I(b, 'add', I(b, 'mul', al, ch), I(b, 'mul', ah, cl));
    return [I(b, 'mul', al, cl), I(b, 'add', b['rv.mulhu'](al, cl), cross)];
  }),
  'i64.and': bin((b, [al, ah], [cl, ch]) => [I(b, 'and', al, cl), I(b, 'and', ah, ch)]),
  'i64.or': bin((b, [al, ah], [cl, ch]) => [I(b, 'or', al, cl), I(b, 'or', ah, ch)]),
  'i64.xor': bin((b, [al, ah], [cl, ch]) => [I(b, 'xor', al, cl), I(b, 'xor', ah, ch)]),
  'i64.shl': shift('shl'),
  'i64.shr_s': shift('shr_s'),
  'i64.shr_u': shift('shr_u'),
  'i64.rotl': shift('rotl'),
  'i64.rotr': shift('rotr'),
  'i64.div_s': divrem('__divdi3', true),
  'i64.div_u': divrem('__udivdi3', false),
  'i64.rem_s': divrem('__moddi3', false), // INT64_MIN % -1 is 0 in Wasm and in libgcc: no overflow check
  'i64.rem_u': divrem('__umoddi3', false),

  'i64.eqz': (v, b, cx) => {
    const [lo, hi] = cx.pair(v.arg(0));
    return [I(b, 'eqz', I(b, 'or', lo, hi))];
  },
  'i64.eq': bin((b, a, c) => [I(b, 'eqz', xorOr(b, a, c))]),
  'i64.ne': bin((b, a, c) => [I(b, 'ne', xorOr(b, a, c), k32(b, 0))]),
  'i64.lt_s': compare('lt_s', 'lt_u'),
  'i64.lt_u': compare('lt_u', 'lt_u'),
  'i64.gt_s': compare('gt_s', 'gt_u'),
  'i64.gt_u': compare('gt_u', 'gt_u'),
  'i64.le_s': compare('lt_s', 'le_u'),
  'i64.le_u': compare('lt_u', 'le_u'),
  'i64.ge_s': compare('gt_s', 'ge_u'),
  'i64.ge_u': compare('gt_u', 'ge_u'),

  // clz: the high word's, or 32 + the low word's when the high word is 0; ctz the other way round
  'i64.clz': (v, b, cx) => {
    const [lo, hi] = cx.pair(v.arg(0));
    return [b.select(I(b, 'clz', hi), I(b, 'add', I(b, 'clz', lo), k32(b, 32)), hi), k32(b, 0)];
  },
  'i64.ctz': (v, b, cx) => {
    const [lo, hi] = cx.pair(v.arg(0));
    return [b.select(I(b, 'ctz', lo), I(b, 'add', I(b, 'ctz', hi), k32(b, 32)), lo), k32(b, 0)];
  },
  'i64.popcnt': (v, b, cx) => {
    const [lo, hi] = cx.pair(v.arg(0));
    return [I(b, 'add', I(b, 'popcnt', lo), I(b, 'popcnt', hi)), k32(b, 0)];
  },
  'i64.extend8_s': signExt('extend8_s'),
  'i64.extend16_s': signExt('extend16_s'),
  'i64.extend32_s': signExt(null),
  'i64.extend_i32_s': (v, b, cx) => {
    const x = cx.one(v.arg(0));
    return [x, I(b, 'shr_s', x, k32(b, 31))];
  },
  'i64.extend_i32_u': (v, b, cx) => [cx.one(v.arg(0)), k32(b, 0)],
  'i32.wrap_i64': (v, _b, cx) => [cx.pair(v.arg(0))[0]],

  'i64.load8_s': loadNarrow('i32.load8_s', true),
  'i64.load8_u': loadNarrow('i32.load8_u', false),
  'i64.load16_s': loadNarrow('i32.load16_s', true),
  'i64.load16_u': loadNarrow('i32.load16_u', false),
  'i64.load32_s': loadNarrow('i32.load', true),
  'i64.load32_u': loadNarrow('i32.load', false),
  'i64.store8': storeNarrow('i32.store8'),
  'i64.store16': storeNarrow('i32.store16'),
  'i64.store32': storeNarrow('i32.store'),

  'i64.trunc_f32_s': truncTo64('f32', false),
  'i64.trunc_f32_u': truncTo64('f32', true),
  'i64.trunc_f64_s': truncTo64('f64', false),
  'i64.trunc_f64_u': truncTo64('f64', true),
  'i64.trunc_sat_f32_s': truncSatTo64('f32', false),
  'i64.trunc_sat_f32_u': truncSatTo64('f32', true),
  'i64.trunc_sat_f64_s': truncSatTo64('f64', false),
  'i64.trunc_sat_f64_u': truncSatTo64('f64', true),
  'f32.convert_i64_s': convertFrom64('f32', false),
  'f32.convert_i64_u': convertFrom64('f32', true),
  'f64.convert_i64_s': convertFrom64('f64', false),
  'f64.convert_i64_u': convertFrom64('f64', true),

  // the bits of an f64 as two words, and back: bridges the f64 pass removes
  'i64.reinterpret_f64': (v, b, cx: Cx) => {
    const t = b['f64.split'](cx.one(v.arg(0)));
    return [b.proj(t, { index: 0, ty: 'i32' }), b.proj(t, { index: 1, ty: 'i32' })];
  },
  'f64.reinterpret_i64': (v, b, cx) => [b['f64.join'](...cx.pair(v.arg(0)))],

  // the bridges of the v128 pass (an i64x2 lane and its two words): the words are the pair itself
  'i64.split': (v, _b, cx) => cx.pair(v.arg(0)),
  'i64.join': (v, _b, cx) => [cx.one(v.arg(0)), cx.one(v.arg(1))],
};

/** the i64 pass: a wasm (or wasm-rv32) module to a wasm-rv32 module without i64 values */
export const i64Pass = splitPass({ name: 'rv32-i64', type: 'i64', cases: I64_CASES });
