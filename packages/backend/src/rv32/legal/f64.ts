// f64.ts — the f64 pass: the P4 has no D extension, so every f64 value becomes the two words of its bits (lo, hi).
// neg, abs, copysign, reinterpret, constants, loads, stores and select stay inline bit operations on the pair (the
// engine in split.ts does constants, loads, stores, select, globals and calls); arithmetic, comparisons, conversions,
// sqrt and rounding call libgcc's soft-float routines and libm (helpers.ts). min and max test for NaN inline and order
// the operands with two comparison calls. Runs after the i64 pass: no i64 value is left to meet.

import type { AnyBuilder, AnyValue } from '@go-go-golems/compiler-toolkit';
import { f64bits } from '@go-go-golems/ctk-mid';
import { hi32, lo32 } from './boundary.ts';
import { helperCall, k32, splitPass } from './split.ts';
import type { Case } from './split.ts';

const OVERFLOW = 'integer overflow';
const INVALID = 'invalid conversion to integer';
const SIGN = -0x80000000;
const MAG = 0x7fffffff;
const QUIET = 0x00080000; // the quiet bit of an f64 NaN, in the high word

type Pair = [AnyValue, AnyValue];
const I = (b: AnyBuilder, op: string, ...a: AnyValue[]): AnyValue => b[`i32.${op}`](...a);
const P = ['i32', 'i32'];
/** an f64 constant as a pair of i32 constants */
const dconst = (b: AnyBuilder, x: number): Pair => {
  const bits = f64bits(x);
  return [k32(b, lo32(bits)), k32(b, hi32(bits))];
};
/** whether a pair is a NaN: exponent all ones and a mantissa that is not zero */
function isNaN64(b: AnyBuilder, [lo, hi]: Pair): AnyValue {
  const m = I(b, 'and', hi, k32(b, MAG));
  const inf = k32(b, 0x7ff00000);
  return I(b, 'or', I(b, 'gt_u', m, inf), I(b, 'and', I(b, 'eq', m, inf), I(b, 'ne', lo, k32(b, 0))));
}
/** a comparison through libgcc: the helper's result tested against 0 (its documented contract) */
const CMP: Record<string, [string, string]> = {
  eq: ['__eqdf2', 'eqz'],
  ne: ['__nedf2', 'ne'],
  lt: ['__ltdf2', 'lt_s'],
  le: ['__ledf2', 'le_s'],
  gt: ['__gtdf2', 'gt_s'],
  ge: ['__gedf2', 'ge_s'],
};
function fcmp(b: AnyBuilder, op: string, a: Pair, c: Pair): AnyValue {
  const [helper, test] = CMP[op];
  const [r] = helperCall(b, helper, [...a, ...c], ['i32']);
  return test === 'eqz' ? I(b, 'eqz', r) : I(b, test, r, k32(b, 0));
}

const unary = (f: (b: AnyBuilder, a: Pair) => AnyValue[]): Case => (v, b, cx) => f(b, cx.pair(v.arg(0)));
const bin = (f: (b: AnyBuilder, a: Pair, c: Pair) => AnyValue[]): Case => (v, b, cx) => f(b, cx.pair(v.arg(0)), cx.pair(v.arg(1)));
const call1 = (helper: string) => unary((b, a) => helperCall(b, helper, a, P));
const call2 = (helper: string) => bin((b, a, c) => helperCall(b, helper, [...a, ...c], P));
const compare = (op: string) => bin((b, a, c) => [fcmp(b, op, a, c)]);

/**
 * min and max. A NaN operand gives a NaN: the first NaN operand, quieted (canonical when it was canonical, arithmetic
 * otherwise, as Wasm requires). Otherwise the smaller (larger) operand by two comparisons; equal operands are either
 * the same bits or +0 and -0, and OR (AND) of the bits gives -0 for min (+0 for max).
 */
const minmax = (max: boolean): Case =>
  bin((b, a, c) => {
    const [al, ah] = a,
      [cl, ch] = c;
    const nanA = isNaN64(b, a),
      nan = I(b, 'or', nanA, isNaN64(b, c));
    const first = fcmp(b, max ? 'gt' : 'lt', a, c); // a wins
    const second = fcmp(b, max ? 'lt' : 'gt', a, c); // c wins
    const join = max ? 'and' : 'or';
    const rl = b.select(al, b.select(cl, I(b, join, al, cl), second), first);
    const rh = b.select(ah, b.select(ch, I(b, join, ah, ch), second), first);
    const nl = b.select(al, cl, nanA);
    const nh = I(b, 'or', b.select(ah, ch, nanA), k32(b, QUIET));
    return [b.select(nl, rl, nan), b.select(nh, rh, nan)];
  });

/** i32.trunc_f64_s/u: NaN traps "invalid conversion", out of range "integer overflow", then the helper */
const truncTo32 = (unsigned: boolean): Case =>
  unary((b, x) => {
    b.trap_if(isNaN64(b, x), { msg: INVALID });
    const [lo, hi] = unsigned ? [-1, 2 ** 32] : [-2147483649, 2147483648];
    b.trap_if(I(b, 'or', fcmp(b, 'le', x, dconst(b, lo)), fcmp(b, 'ge', x, dconst(b, hi))), { msg: OVERFLOW });
    return helperCall(b, unsigned ? '__fixunsdfsi' : '__fixdfsi', x, ['i32']);
  });
/** i32.trunc_sat_f64_s/u: NaN gives 0, out of range the nearest bound, else the helper */
const truncSatTo32 = (unsigned: boolean): Case =>
  unary((b, x) => {
    const [r] = helperCall(b, unsigned ? '__fixunsdfsi' : '__fixdfsi', x, ['i32']);
    if (unsigned) {
      const zero = I(b, 'or', isNaN64(b, x), fcmp(b, 'le', x, dconst(b, 0)));
      const over = fcmp(b, 'ge', x, dconst(b, 2 ** 32));
      return [b.select(k32(b, -1), b.select(k32(b, 0), r, zero), over)];
    }
    const under = fcmp(b, 'lt', x, dconst(b, -(2 ** 31)));
    const over = fcmp(b, 'ge', x, dconst(b, 2 ** 31));
    const s = b.select(k32(b, 0x7fffffff), b.select(k32(b, SIGN), r, under), over);
    return [b.select(k32(b, 0), s, isNaN64(b, x))];
  });

export const F64_CASES: Record<string, Case> = {
  'f64.neg': unary((b, [lo, hi]) => [lo, I(b, 'xor', hi, k32(b, SIGN))]),
  'f64.abs': unary((b, [lo, hi]) => [lo, I(b, 'and', hi, k32(b, MAG))]),
  'f64.copysign': bin((b, [al, ah], [, ch]) => [al, I(b, 'or', I(b, 'and', ah, k32(b, MAG)), I(b, 'and', ch, k32(b, SIGN)))]),
  'f64.add': call2('__adddf3'),
  'f64.sub': call2('__subdf3'),
  'f64.mul': call2('__muldf3'),
  'f64.div': call2('__divdf3'),
  'f64.min': minmax(false),
  'f64.max': minmax(true),
  'f64.sqrt': call1('sqrt'),
  'f64.floor': call1('floor'),
  'f64.ceil': call1('ceil'),
  'f64.trunc': call1('trunc'),
  'f64.nearest': call1('nearbyint'),
  'f64.eq': compare('eq'),
  'f64.ne': compare('ne'),
  'f64.lt': compare('lt'),
  'f64.le': compare('le'),
  'f64.gt': compare('gt'),
  'f64.ge': compare('ge'),
  'f64.promote_f32': (v, b, cx) => helperCall(b, '__extendsfdf2', [cx.one(v.arg(0))], P),
  'f32.demote_f64': unary((b, x) => helperCall(b, '__truncdfsf2', x, ['f32'])),
  'f64.convert_i32_s': (v, b, cx) => helperCall(b, '__floatsidf', [cx.one(v.arg(0))], P),
  'f64.convert_i32_u': (v, b, cx) => helperCall(b, '__floatunsidf', [cx.one(v.arg(0))], P),
  'i32.trunc_f64_s': truncTo32(false),
  'i32.trunc_f64_u': truncTo32(true),
  'i32.trunc_sat_f64_s': truncSatTo32(false),
  'i32.trunc_sat_f64_u': truncSatTo32(true),
  // the bridges of the i64 pass: the bits are the pair itself
  'f64.split': (v, _b, cx) => cx.pair(v.arg(0)),
  'f64.join': (v, _b, cx) => [cx.one(v.arg(0)), cx.one(v.arg(1))],
};

/** the f64 pass: a wasm-rv32 module without i64 values to one without f64 values */
export const f64Pass = splitPass({ name: 'rv32-f64', type: 'f64', cases: F64_CASES });
