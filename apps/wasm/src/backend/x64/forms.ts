// x64/forms.ts — the two forms an i32 can have in a 64-bit register, and which values of a function take the second.
//
// An i32 value v sits in a general register as a 64-bit integer N(v) whose low 32 bits are v. Two forms:
//   - zero-extended (ZX), N(v) = u32(v): what every 32-bit instruction writes, and what the backend assumed until
//     CTK-013 for every i32 (x64/ir.ts);
//   - sign-extended (SX), N(v) = s32(v): a 64-bit `mov r, imm` of a negative constant, and 64-bit adds of SX values
//     that do not wrap as signed numbers (opt/ranges.ts `nsw`).
// A value whose signed range lies in [0, 2^31) ("dual") has N(v) = u32(v) = s32(v) in both forms.
//
// Why: an address [r15 + index*scale + disp] is computed in 64 bits. Folding the constant k of `i32.add(x, k)` into
// disp is exact only when N(x)*scale + k equals u32(x*scale + k), i.e. when N(x)*scale + k lies in [0, 2^32). For clang's
// loops that count a negative index up to 0 (`row + counter + K`, counter in [-4080, -16]) that holds for the signed
// value of `row + counter` and not for the unsigned one (which wraps). So such a sum, the counter and its increment are
// kept sign-extended; the address of every access folds.
//
// Which values: seeds are the indices of accesses whose fold fails with the unsigned range and succeeds with the signed
// one; a seed is taken with everything it needs (`producible`): constants, nsw adds and subtractions of SX or dual
// values, block parameters whose every incoming argument is SX or dual. A seed that needs anything else is dropped.
//
// What every consumer of an SX value must get (select.ts applies it; tests in test/signed.test.ts):
//   - reads the low 32 bits only (any 32-bit ALU op, compare, test, shift count, division, i32 store, global.set of an
//     i32, extend8/16_s, i64.extend_i32_s, f32/f64.convert_i32_s, f32.reinterpret_i32, select (cmov writes 32 bits),
//     a branch condition, i32x4/i16x8/i8x16 splat and replace_lane, a v128 shift count): takes it as it is;
//   - an address index (loads, stores, v128 accesses, mem.check, mem.checks, mem.inbounds): memOperand folds with the
//     range of N(index) (the signed range for SX), or zero-extends the index when nothing folds;
//   - reads all 64 bits (i64.extend_i32_u, f32/f64.convert_i32_u, switch, call and call_indirect arguments and index,
//     returns, runtime calls, the 64-bit lea of an offset >= 2^31, an edge into a block parameter that is not SX, and
//     anything not listed above): gets a zero-extended copy (`mov r32, r32`), unless the value is dual.

import type { AnyValue, Fn } from '@go-go-golems/compiler-toolkit';
import { LOADS, STORES } from '../../opcodes.ts';
import { V128_ACCESS_KINDS } from '../../ir.ts';
import { constU32 } from '../../opt/ranges.ts';
import type { Range, Ranges, SignedRanges } from '../../opt/ranges.ts';

type V = AnyValue;

const ACCESSES: ReadonlySet<string> = new Set<string>([...LOADS, ...STORES, ...V128_ACCESS_KINDS, 'mem.check', 'mem.checks', 'mem.inbounds']);
/** the ops whose operand 0 is an address (memOperand) */
export const isAccess = (v: V): boolean => ACCESSES.has(v.kind);

const fitsI32 = (x: number): boolean => x >= -(2 ** 31) && x < 2 ** 31;

export interface Forms {
  /** the i32 values held sign-extended */
  sx: ReadonlySet<V>;
  /** whether N(v) = u32(v) = s32(v) for every execution (signed range in [0, 2^31)) */
  dual(v: V): boolean;
  /** whether v is held sign-extended and is not dual: a 64-bit reader needs a zero-extended copy */
  needsZext(v: V): boolean;
  /** the range of N(v), the 64-bit register value of an i32 v in its form, or null */
  reg(v: V): Range | null;
}

/** the u32 range of an i32 from both analyses */
function u32Range(v: V, R: Ranges, S: SignedRanges): Range | null {
  const u = R.of(v),
    s = S.of(v);
  // a signed range on one side of zero is an unsigned range too
  const fromS = s && s.lo >= 0 ? s : s && s.hi < 0 ? { lo: s.lo + 2 ** 32, hi: s.hi + 2 ** 32 } : null;
  if (!u) return fromS;
  if (!fromS) return u;
  const lo = Math.max(u.lo, fromS.lo),
    hi = Math.min(u.hi, fromS.hi);
  return lo <= hi ? { lo, hi } : u;
}

/**
 * The address of an access as the selector folds it: p = (x << s) + k, with x the index, peeled like memOperand peels
 * the lowered values (a chain of constant adds, then a left shift by 1..3).
 */
function peel(p: V): { x: V; k: number; scale: number }[] {
  const out: { x: V; k: number; scale: number }[] = [];
  let x = p,
    k = 0;
  for (let n = 0; n < 16; n++) {
    if (n > 0 && x.uses.length !== 1) break; // the lowering folds only single-use inner adds into one lea
    const k1 = x.kind === 'i32.add' || x.kind === 'i32.sub' ? constU32(x.arg(1)) : null;
    const k0 = x.kind === 'i32.add' ? constU32(x.arg(0)) : null;
    if (k1 === null && k0 === null) break;
    const c = k1 !== null ? (x.kind === 'i32.sub' ? -(k1 | 0) : k1 | 0) : k0! | 0;
    x = k1 !== null ? x.arg(0) : x.arg(1);
    k += c;
  }
  out.push({ x, k, scale: 1 });
  if (x.kind === 'i32.shl') {
    const s = constU32(x.arg(1));
    if (s !== null && s >= 1 && s <= 3) out.push({ x: x.arg(0), k, scale: 2 ** s });
  }
  return out;
}

const folds = (r: Range | null, k: number, scale: number, offset: number): boolean =>
  !!r && r.lo * scale + k >= 0 && r.hi * scale + k < 2 ** 32 && fitsI32(k + offset);

/** the forms of a function's i32 values (see the file's header) */
export function chooseForms(fn: Fn<any>, R: Ranges, S: SignedRanges): Forms {
  const sx = new Set<V>();
  const dual = (v: V): boolean => {
    const s = S.of(v);
    return !!s && s.lo >= 0;
  };
  const into = new Map<any, { t: V; k: number }[]>();
  for (const b of fn.blocks as any[]) {
    const t = b.terminator as V | null;
    if (!t || !t.targets) continue;
    (t.edges as { block: any }[]).forEach((e, k) => {
      if (!into.has(e.block)) into.set(e.block, []);
      into.get(e.block)!.push({ t, k });
    });
  }
  /** whether v can be held sign-extended, with what that needs added to `need` */
  const producible = (v: V, need: Set<V>): boolean => {
    if (dual(v) || sx.has(v) || need.has(v)) return true;
    if (v.type !== 'i32') return false;
    switch (v.kind) {
      case 'i32.const':
        need.add(v);
        return true;
      case 'i32.add':
      case 'i32.sub':
        if (!S.nsw(v)) return false;
        need.add(v);
        return producible(v.arg(0), need) && producible(v.arg(1), need);
      case 'arg': {
        const blk = v.block as any;
        const es = into.get(blk);
        if (!es || !es.length) return false;
        const i = (blk.params as V[]).indexOf(v);
        need.add(v);
        return es.every(({ t, k }) => producible((t.edges as { args: V[] }[])[k].args[i], need));
      }
    }
    return false;
  };
  for (const a of fn.values() as V[]) {
    if (!isAccess(a)) continue;
    const offset = a.kind.startsWith('mem.') ? 0 : (a.attrs.offset as number);
    if (offset >= 2 ** 31) continue;
    for (const { x, k, scale } of peel(a.arg(0))) {
      if (folds(u32Range(x, R, S), k, scale, offset)) break; // folds as it is
      if (dual(x) || !folds(S.of(x), k, scale, offset)) continue;
      const need = new Set<V>();
      if (producible(x, need)) {
        for (const v of need) sx.add(v);
        break;
      }
    }
  }
  return {
    sx,
    dual,
    needsZext: v => sx.has(v) && !dual(v),
    reg: v => (sx.has(v) ? S.of(v) : u32Range(v, R, S)),
  };
}
