// fixups.ts — the in-place passes of RV32 legalization: f32 operations in terms of the F extension's instructions
// (design doc section 4.4), the traps of i32 division (section 4.6), and bit counts without Zbb. Each replaces a value by a short sequence
// built just before it (`replaceWith`); the types do not change, so no function is rebuilt.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue } from '@go-go-golems/compiler-toolkit';
import type { RoundingMode } from './riscv.ts';
import { k32 } from './split.ts';

const OVERFLOW = 'integer overflow';
const DIV0 = 'integer divide by zero';
const INVALID = 'invalid conversion to integer';
const I = (b: AnyBuilder, op: string, ...a: AnyValue[]): AnyValue => b[`i32.${op}`](...a);
const f32c = (b: AnyBuilder, bits: number): AnyValue => b['f32.const']({ bits });
const TWO23 = 0x4b000000,
  TWO31 = 0x4f000000,
  MINUS_TWO31 = 0xcf000000,
  TWO32 = 0x4f800000,
  MINUS_ONE = 0xbf800000;

type Fix = (b: AnyBuilder, args: AnyValue[]) => AnyValue;

/** fmin.s/fmax.s return the other operand of a NaN: two feq.s self-tests send a NaN to fadd.s, whose NaN is canonical */
const minmax =
  (op: string): Fix =>
  (b, [x, y]) => {
    const ordered = I(b, 'and', b['rv.feq.s'](x, x), b['rv.feq.s'](y, y));
    return b.select(b[op](x, y), b['f32.add'](x, y), ordered);
  };
/**
 * floor, ceil, trunc, nearest: below 2^23 in magnitude, to an integer with fcvt.w.s in the rounding mode and back,
 * with the sign of x (so -0.5 rounds to -0); at 2^23 or above, or for an infinity, x is integral already, and x + 0
 * returns it, or quiets a NaN to the canonical NaN.
 */
const round =
  (rm: RoundingMode): Fix =>
  (b, [x]) => {
    const small = b['rv.flt.s'](b['rv.fsgnjx.s'](x, x), f32c(b, TWO23));
    const r = b['rv.fsgnj.s'](b['rv.fcvt.s.w'](b['rv.fcvt.w.s'](x, { rm })), x);
    return b.select(r, b['f32.add'](x, f32c(b, 0)), small);
  };
/** i32.trunc_f32_s/u: NaN traps "invalid conversion", out of range "integer overflow", then fcvt with RTZ */
const trunc =
  (unsigned: boolean): Fix =>
  (b, [x]) => {
    b.trap_if(I(b, 'eqz', b['rv.feq.s'](x, x)), { msg: INVALID });
    const out = unsigned
      ? I(b, 'or', b['rv.fle.s'](x, f32c(b, MINUS_ONE)), b['rv.fle.s'](f32c(b, TWO32), x))
      : I(b, 'or', b['rv.flt.s'](x, f32c(b, MINUS_TWO31)), b['rv.fle.s'](f32c(b, TWO31), x));
    b.trap_if(out, { msg: OVERFLOW });
    return b[unsigned ? 'rv.fcvt.wu.s' : 'rv.fcvt.w.s'](x, { rm: 'rtz' });
  };
/** i32.trunc_sat_f32_s/u: fcvt saturates, but a NaN gives the maximum; feq.s, neg, and make it 0 */
const truncSat =
  (unsigned: boolean): Fix =>
  (b, [x]) => {
    const r = b[unsigned ? 'rv.fcvt.wu.s' : 'rv.fcvt.w.s'](x, { rm: 'rtz' });
    return I(b, 'and', r, I(b, 'sub', k32(b, 0), b['rv.feq.s'](x, x)));
  };
const same =
  (op: string, swap = false): Fix =>
  (b, [x, y]) =>
    swap ? b[op](y, x) : b[op](x, y);

export const F32_FIXES: Record<string, Fix> = {
  'f32.min': minmax('rv.fmin.s'),
  'f32.max': minmax('rv.fmax.s'),
  'f32.floor': round('rdn'),
  'f32.ceil': round('rup'),
  'f32.trunc': round('rtz'),
  'f32.nearest': round('rne'),
  'i32.trunc_f32_s': trunc(false),
  'i32.trunc_f32_u': trunc(true),
  'i32.trunc_sat_f32_s': truncSat(false),
  'i32.trunc_sat_f32_u': truncSat(true),
  'f32.convert_i32_s': (b, [x]) => b['rv.fcvt.s.w'](x),
  'f32.convert_i32_u': (b, [x]) => b['rv.fcvt.s.wu'](x),
  'f32.eq': same('rv.feq.s'),
  'f32.ne': (b, [x, y]) => I(b, 'eqz', b['rv.feq.s'](x, y)),
  'f32.lt': same('rv.flt.s'),
  'f32.gt': same('rv.flt.s', true),
  'f32.le': same('rv.fle.s'),
  'f32.ge': same('rv.fle.s', true),
  'f32.copysign': same('rv.fsgnj.s'),
  'f32.neg': (b, [x]) => b['rv.fsgnjn.s'](x, x),
  'f32.abs': (b, [x]) => b['rv.fsgnjx.s'](x, x),
};

/** RISC-V's div and rem never trap: Wasm's traps become explicit checks before them */
export const DIV_FIXES: Record<string, Fix> = {
  'i32.div_s': (b, [x, y]) => {
    b.trap_if(I(b, 'eqz', y), { msg: DIV0 });
    b.trap_if(I(b, 'and', I(b, 'eq', x, k32(b, -0x80000000)), I(b, 'eq', y, k32(b, -1))), { msg: OVERFLOW });
    return b['rv.div'](x, y);
  },
  'i32.div_u': (b, [x, y]) => {
    b.trap_if(I(b, 'eqz', y), { msg: DIV0 });
    return b['rv.divu'](x, y);
  },
  // INT_MIN % -1 is 0 in Wasm and on RISC-V
  'i32.rem_s': (b, [x, y]) => {
    b.trap_if(I(b, 'eqz', y), { msg: DIV0 });
    return b['rv.rem'](x, y);
  },
  'i32.rem_u': (b, [x, y]) => {
    b.trap_if(I(b, 'eqz', y), { msg: DIV0 });
    return b['rv.remu'](x, y);
  },
};

/**
 * clz, ctz, popcnt without Zbb: libgcc's __clzsi2, __ctzsi2, __popcountsi2; clz and ctz of 0 are undefined there, so
 * 0 gives 32 by a select. (i64's bit counts are made of these by the i64 pass, so this runs after it.)
 */
const count =
  (helper: string, zeroCheck: boolean): Fix =>
  (b, [x]) => {
    const r = b.helper(x, { sym: helper, ty: 'i32' });
    return zeroCheck ? b.select(k32(b, 32), r, I(b, 'eqz', x)) : r;
  };
export const BIT_FIXES: Record<string, Fix> = {
  'i32.clz': count('__clzsi2', true),
  'i32.ctz': count('__ctzsi2', true),
  'i32.popcnt': count('__popcountsi2', false),
};

const fixPass = (name: string, fixes: Record<string, Fix>) =>
  tk.pass(name).each(v => {
    const f = fixes[v.kind];
    if (f) v.replaceWith(b => f(b, v.args));
  });

/** f32 in terms of the F extension: min, max, rounding, conversions to and from i32, comparisons, sign injection */
export const f32Pass = fixPass('rv32-f32', F32_FIXES);
/** i32 division and remainder: trap checks, then RISC-V's div, divu, rem, remu */
export const divPass = fixPass('rv32-div', DIV_FIXES);
/** clz, ctz and popcnt as libgcc calls, for a core without Zbb */
export const bitsPass = fixPass('rv32-bits', BIT_FIXES);
