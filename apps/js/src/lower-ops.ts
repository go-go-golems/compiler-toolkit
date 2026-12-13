import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { ARITH, INT32_MIN, checksOf } from './tjs.ts';
import type { CheckKind } from './tjs.ts';

type B = AnyBuilder & Record<string, any>;

/** the mid op of each plain tjs op */
export const MID: Record<string, string> = {
  int32_add: 'i32.add',
  int32_sub: 'i32.sub',
  int32_mul: 'i32.mul',
  int32_div: 'i32.div_s',
  int32_mod: 'i32.rem_s',
  int32_shr_logical: 'i32.shr_u',
  int32_and: 'i32.and',
  int32_or: 'i32.or',
  int32_xor: 'i32.xor',
  int32_shl: 'i32.shl',
  int32_sar: 'i32.shr_s',
  int32_eq: 'i32.eq',
  int32_lt: 'i32.lt_s',
  int32_le: 'i32.le_s',
  int32_gt: 'i32.gt_s',
  int32_ge: 'i32.ge_s',
};

/**
 * For each checked op: its checks, as mid conditions that are non-zero when the check fails. A check is `before` the
 * operation (it would make the machine instruction trap) or `after` it (it reads the result r).
 */
const CHECK_TESTS: Record<string, Partial<Record<CheckKind, { when: 'before' | 'after'; test: (b: B, x: V, y: V, r: V) => V }>>> = {
  // add, sub, mul: mid's overflow predicates, after the result (legalizeMid's expansion reuses it on other targets)
  checked_int32_add: {
    overflow: { when: 'after', test: (b, x, y) => b['i32.add_overflow'](x, y) },
  },
  checked_int32_sub: {
    overflow: { when: 'after', test: (b, x, y) => b['i32.sub_overflow'](x, y) },
  },
  checked_int32_mul: {
    overflow: { when: 'after', test: (b, x, y) => b['i32.mul_overflow'](x, y) },
    minus_zero: { when: 'after', test: (b, x, y, r) => b['i32.and'](b['i32.eqz'](r), b['i32.lt_s'](b['i32.or'](x, y), b['i32.const'](0))) },
  },
  checked_int32_div: {
    zero: { when: 'before', test: (b, _x, y) => b['i32.eqz'](y) },
    overflow: { when: 'before', test: (b, x, y) => b['i32.and'](b['i32.eq'](x, b['i32.const'](INT32_MIN)), b['i32.eq'](y, b['i32.const'](-1))) },
    minus_zero: { when: 'before', test: (b, x, y) => b['i32.and'](b['i32.eqz'](x), b['i32.lt_s'](y, b['i32.const'](0))) },
    remainder: { when: 'after', test: (b, x, y, r) => b['i32.ne'](b['i32.mul'](r, y), x) },
  },
  checked_int32_mod: {
    zero: { when: 'before', test: (b, _x, y) => b['i32.eqz'](y) },
    minus_zero: { when: 'after', test: (b, x, _y, r) => b['i32.and'](b['i32.eqz'](r), b['i32.lt_s'](x, b['i32.const'](0))) },
  },
  checked_int32_neg: {
    minus_zero: { when: 'before', test: (b, x) => b['i32.eqz'](x) },
    overflow: { when: 'before', test: (b, x) => b['i32.eq'](x, b['i32.const'](INT32_MIN)) },
  },
  checked_int32_shr_logical: {
    unsigned: { when: 'after', test: (b, _x, _y, r) => b['i32.lt_s'](r, b['i32.const'](0)) },
  },
};

/** the builtin of each generic op (runtime/generic.rtq) */
export const BINARY_BUILTIN: Record<string, string> = {
  add: 'GenericAdd',
  sub: 'GenericSubtract',
  mul: 'GenericMultiply',
  div: 'GenericDivide',
  mod: 'GenericModulus',
  bitor: 'GenericBitwiseOr',
  bitxor: 'GenericBitwiseXor',
  bitand: 'GenericBitwiseAnd',
  shl: 'GenericShiftLeft',
  sar: 'GenericShiftRight',
  shr: 'GenericShiftRightLogical',
  exp: 'GenericExponentiate',
};
export const UNARY_BUILTIN: Record<string, string> = { inc: 'GenericIncrement', dec: 'GenericDecrement', neg: 'GenericNegate', bitnot: 'GenericBitwiseNot', to_numeric: 'ToNumber', to_number: 'ToNumber' };
export const COMPARE_BUILTIN: Record<string, string> = {
  lt: 'GenericLessThan',
  le: 'GenericLessThanOrEqual',
  gt: 'GenericGreaterThan',
  ge: 'GenericGreaterThanOrEqual',
  eq: 'GenericEqual',
  strict_eq: 'GenericStrictEqual',
};
/** TypeofKind's codes (generic.rtq) each typeof literal is true for; the literals of kinds that do not exist yet match no
 * code the builtin gives */
export const TYPEOF_CODES: Record<string, number[]> = { number: [0], undefined: [1], boolean: [2], object: [3, 4], function: [5], string: [6], symbol: [7], bigint: [8] };

/** Both policies must test for traps before the operation and inspect overflow
 * afterwards. The caller decides where a failed check transfers control. */
export function checkedArithmetic(b: B, v: V, of: (operand: V) => V, fail: (condition: V) => void): V {
  const k = v.kind;
  const [x, y] = (v.args as V[]).slice(0, ARITH[k].arity).map(of);
  const tests = CHECK_TESTS[k];
  const checks = checksOf(v);
  for (const c of checks) if (tests[c]!.when === 'before') fail(tests[c]!.test(b, x, y, x));
  const result = k === 'checked_int32_neg' ? b['i32.sub'](b['i32.const'](0), x) : b[MID[ARITH[k].plain]](x, y);
  for (const c of checks) if (tests[c]!.when === 'after') fail(tests[c]!.test(b, x, y, result));
  return result;
}
