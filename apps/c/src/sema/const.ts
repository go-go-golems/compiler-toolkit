// const.ts — constant expressions (C11 6.6) on the typed tree: their values (integers, floats, and address constants,
// a symbol or a string literal plus an offset) with C's semantics on wasm32, and the wrapping of an integer to its type.
// Sema evaluates array sizes, case labels, enumerators, builtins' constant arguments and static initializers with
// them; the lowering writes static data from them and branches on constant conditions directly.

import { T, intOf, isFloat, isInteger, sizeOf, quietNaN, signBit, toF32 } from './types.ts';
import type { CType } from './types.ts';
import type { StrLit, Sym, TExpr } from './tast.ts';

/** the value of a constant expression: an integer, a float, or an address (a symbol or string plus an offset) */
export type ConstVal =
  | { k: 'int'; v: bigint }
  | { k: 'float'; v: number }
  | { k: 'addr'; sym: Sym | null; str: StrLit | null; offset: number };

/** wrap an integer to a type's width and signedness */
export function wrapInt(v: bigint, t: CType): bigint {
  const it = intOf(t.k === 'ptr' ? T.ulong : t);
  if (it.kind === 'bool') return v !== 0n ? 1n : 0n;
  return it.signed ? BigInt.asIntN(it.size * 8, v) : BigInt.asUintN(it.size * 8, v);
}

/**
 * an integer as the nearest float (ties to even), rounded once, as f32.convert_i64 does: through a double first, an
 * integer beyond 2^53 would be rounded twice
 */
export function bigToF32(v: bigint): number {
  const a = v < 0n ? -v : v;
  if (a <= 1n << 53n) return Math.fround(Number(v));
  const drop = BigInt(a.toString(2).length - 24);
  let m = a >> drop;
  const rem = a - (m << drop),
    half = 1n << (drop - 1n);
  if (rem > half || (rem === half && m & 1n)) m += 1n;
  const r = Number(m) * 2 ** Number(drop);
  return v < 0n ? -r : r;
}

/**
 * whether a constant is not zero, or null when that is not known at translation time: the address of a weak
 * symbol that is not defined (here) is null when no unit defines it (musl's `if (&__sym)`, `if (weak_fn)`)
 */
function truth(c: ConstVal): boolean | null {
  if (c.k === 'addr') return c.sym && c.sym.attrs.weak && !c.sym.defined ? null : true;
  return c.k === 'int' ? c.v !== 0n : c.v !== 0;
}

/** the value of a constant expression (integer, float, or address constant), or null if it is not one */
export function constValue(e: TExpr): ConstVal | null {
  switch (e.k) {
    case 'int':
      return { k: 'int', v: e.value };
    case 'float':
      return { k: 'float', v: e.value };
    case 'cast': {
      if (e.type.k === 'void') return null;
      const c = constValue(e.e);
      if (!c) return null;
      const to = e.type;
      if (c.k === 'addr') return to.k === 'ptr' || (isInteger(to) && sizeOf(to) === 4) ? c : null;
      if (isInteger(to) || to.k === 'ptr') {
        if (c.k === 'float') {
          if (!Number.isFinite(c.v)) return null;
          if (to.k === 'int' && to.kind === 'bool') return { k: 'int', v: c.v !== 0 ? 1n : 0n };
          // as the code does it (lower.ts convert): a saturating truncation to i32 (signed for types narrower than
          // int) or i64, then the narrowing; C leaves an out-of-range value undefined, GCC folds it saturated too
          const it = intOf(to.k === 'ptr' ? T.ulong : to);
          const bits = BigInt(it.size === 8 ? 64 : 32);
          const signed = it.signed || it.size < 4;
          const lo = signed ? -(1n << (bits - 1n)) : 0n;
          const hi = signed ? (1n << (bits - 1n)) - 1n : (1n << bits) - 1n;
          const x = BigInt(Math.trunc(c.v));
          return { k: 'int', v: wrapInt(x < lo ? lo : x > hi ? hi : x, to) };
        }
        return { k: 'int', v: wrapInt(c.v, to) };
      }
      if (isFloat(to)) {
        if (c.k === 'int' && to.size === 4) return { k: 'float', v: bigToF32(c.v) };
        const v = c.k === 'int' ? Number(c.v) : c.v;
        return { k: 'float', v: to.size === 4 ? toF32(v) : v };
      }
      return null;
    }
    case 'decay':
    case 'addr':
      return addrConst(e.e);
    case 'ptradd': {
      const p = constValue(e.p),
        i = constValue(e.i);
      if (!p || !i || i.k !== 'int') return null;
      const d = Number(i.v) * e.size * (e.neg ? -1 : 1);
      if (p.k === 'addr') return { ...p, offset: p.offset + d };
      if (p.k === 'int') return { k: 'int', v: wrapInt(p.v + BigInt(d), e.type) };
      return null;
    }
    case 'ptrdiff': {
      const l = constValue(e.l),
        r = constValue(e.r);
      if (l && r && l.k === 'addr' && r.k === 'addr' && l.sym === r.sym && l.str === r.str) return { k: 'int', v: BigInt((l.offset - r.offset) / e.size) };
      if (l && r && l.k === 'int' && r.k === 'int') return { k: 'int', v: wrapInt((l.v - r.v) / BigInt(e.size), e.type) };
      return null;
    }
    case 'bin': {
      const l = constValue(e.l),
        r = constValue(e.r);
      if (!l || !r) return null;
      if (l.k === 'addr' || r.k === 'addr') {
        // comparisons of an address constant with null are constant in practice (clang folds them)
        if ((e.op === '==' || e.op === '!=') && ((l.k === 'addr' && r.k === 'int' && r.v === 0n) || (r.k === 'addr' && l.k === 'int' && l.v === 0n)))
          return truth(l.k === 'addr' ? l : r) === null ? null : { k: 'int', v: e.op === '!=' ? 1n : 0n };
        return null;
      }
      return constBinary(e.op, l, r, e.l.type, e.type);
    }
    case 'unop': {
      const c = constValue(e.e);
      if (!c || c.k === 'addr') return null;
      if (c.k === 'float') return e.op === '-' ? { k: 'float', v: Number.isNaN(c.v) ? quietNaN(!signBit(c.v)) : -c.v } : null;
      return { k: 'int', v: wrapInt(e.op === '-' ? -c.v : ~c.v, e.type) };
    }
    case 'not': {
      const c = constValue(e.e);
      if (!c) return null;
      const t = truth(c);
      return t === null ? null : { k: 'int', v: t ? 0n : 1n };
    }
    case 'logic': {
      const l = constValue(e.l);
      if (!l) return null;
      const lt = truth(l);
      if (lt === null) return null;
      if (e.op === '&&' && !lt) return { k: 'int', v: 0n };
      if (e.op === '||' && lt) return { k: 'int', v: 1n };
      const r = constValue(e.r);
      if (!r) return null;
      const rt = truth(r);
      return rt === null ? null : { k: 'int', v: rt ? 1n : 0n };
    }
    case 'cond': {
      const c = constValue(e.c);
      if (!c) return null;
      const t = truth(c);
      return t === null ? null : constValue(t ? e.a : e.b);
    }
    case 'comma':
      return null;
    case 'rval':
      return null;
    default:
      return null;
  }
}

export function addrConst(e: TExpr): ConstVal | null {
  switch (e.k) {
    case 'var':
      if (e.sym.kind === 'func' || e.sym.storage === 'global') return { k: 'addr', sym: e.sym, str: null, offset: 0 };
      return null;
    case 'str':
      return { k: 'addr', sym: null, str: e.lit, offset: 0 };
    case 'member': {
      const b = addrConst(e.e);
      return b && b.k === 'addr' ? { ...b, offset: b.offset + e.offset } : null;
    }
    case 'deref':
      return constValue(e.e);
    default:
      return null;
  }
}

/** a binary operator on constants, in the operand type (`lt`), with C's semantics */
export function constBinary(op: string, l: ConstVal, r: ConstVal, lt: CType, rt: CType): ConstVal | null {
  if (l.k === 'float' || r.k === 'float') {
    const a = l.k === 'float' ? l.v : Number((l as { v: bigint }).v),
      b = r.k === 'float' ? r.v : Number((r as { v: bigint }).v);
    const f32 = isFloat(lt) && lt.size === 4;
    // a NaN result: an operand's NaN (its sign kept), else a new one, positive (as clang folds `0.0/0.0`)
    const round = (x: number) => (Number.isNaN(x) ? quietNaN(Number.isNaN(a) ? signBit(a) : Number.isNaN(b) ? signBit(b) : false) : f32 ? Math.fround(x) : x);
    switch (op) {
      case '+':
        return { k: 'float', v: round(a + b) };
      case '-':
        return { k: 'float', v: round(a - b) };
      case '*':
        return { k: 'float', v: round(a * b) };
      case '/':
        return { k: 'float', v: round(a / b) };
      case '==':
        return { k: 'int', v: a === b ? 1n : 0n };
      case '!=':
        return { k: 'int', v: a !== b ? 1n : 0n };
      case '<':
        return { k: 'int', v: a < b ? 1n : 0n };
      case '>':
        return { k: 'int', v: a > b ? 1n : 0n };
      case '<=':
        return { k: 'int', v: a <= b ? 1n : 0n };
      case '>=':
        return { k: 'int', v: a >= b ? 1n : 0n };
    }
    return null;
  }
  const a = (l as { v: bigint }).v,
    b = (r as { v: bigint }).v;
  const t = lt.k === 'ptr' ? T.ulong : intOf(lt);
  const w = (x: bigint) => wrapInt(x, op === '<<' || op === '>>' ? rt : t);
  const bool = (x: boolean): ConstVal => ({ k: 'int', v: x ? 1n : 0n });
  switch (op) {
    case '+':
      return { k: 'int', v: w(a + b) };
    case '-':
      return { k: 'int', v: w(a - b) };
    case '*':
      return { k: 'int', v: w(a * b) };
    case '/':
      if (b === 0n) return null;
      return { k: 'int', v: w(a / b) };
    case '%':
      if (b === 0n) return null;
      return { k: 'int', v: w(a % b) };
    case '&':
      return { k: 'int', v: w(a & b) };
    case '|':
      return { k: 'int', v: w(a | b) };
    case '^':
      return { k: 'int', v: w(a ^ b) };
    case '<<': {
      const bits = BigInt(sizeOf(rt) * 8);
      return { k: 'int', v: w(a << (b & (bits - 1n))) };
    }
    case '>>': {
      const bits = BigInt(sizeOf(rt) * 8);
      return { k: 'int', v: w(a >> (b & (bits - 1n))) };
    }
    case '==':
      return bool(a === b);
    case '!=':
      return bool(a !== b);
    case '<':
      return bool(a < b);
    case '>':
      return bool(a > b);
    case '<=':
      return bool(a <= b);
    case '>=':
      return bool(a >= b);
  }
  return null;
}
