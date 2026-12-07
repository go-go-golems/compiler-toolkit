// expr.ts — FuncLower's expressions (a part of the FuncLower class, attached in function.ts): each typed expression
// to a mid value of its C type's mid type (`gen`), or for its effects only (`genVoid`). Conversions between C types,
// conditions as branches (`condBranch`), arithmetic with its facts (`nsw`, `inbounds`, `exact`), pointer arithmetic,
// complex arithmetic (`cplx`), assignment and compound assignment, `++` and `--`, calls with the ABI's struct
// arguments, sret results and variadic buffer (and the unwind test after a call that may unwind, sjlj.ts), and
// va_arg.

import { fail } from '../diag.ts';
import { constValue } from '../sema/const.ts';
import { T, alignOf, complexPart, intOf, isComplex, isFloat, isInteger, sizeOf } from '../sema/types.ts';
import type { CType } from '../sema/types.ts';
import type { TExpr } from '../sema/tast.ts';
import type { FuncLower, Value, Block } from './function.ts';
import { wt, vt } from './layout.ts';
import { isPow2 } from './memory.ts';
import type { LV } from './memory.ts';

/**
 * the alignment of a variadic argument's slot: its type's, at least 4 and at most 16 (the buffer's own alignment in the
 * caller's frame, so caller and callee agree on the slot of an over-aligned struct, which va_arg copies from there)
 */
const vaAlign = (t: CType): number => Math.min(Math.max(alignOf(t), 4), 16);

/** whether evaluating e may change memory or call something (conservative) */
function mayHaveEffects(e: TExpr): boolean {
  if (['call', 'assign', 'opassign', 'incdec', 'va_arg', 'va_start', 'va_copy', 'stmtexpr', 'builtin', 'compound'].includes(e.k)) return true;
  for (const v of Object.values(e)) if (v !== e.type && v && typeof v === 'object' && 'k' in v && 'type' in v && 'pos' in v && mayHaveEffects(v as TExpr)) return true;
  return false;
}

export const exprMethods = {
  // ------------------------------------------------------------------ conversions
  convert(this: FuncLower, n: Value, from: CType, to: CType): Value {
    if (to.k === 'void') return n;
    // pointers: to and from a number of pointer width (unsigned long), and between pointers nothing at all
    const fromAddr = from.k === 'ptr' || from.k === 'array' || from.k === 'func';
    if (to.k === 'ptr') return this.toPtr(fromAddr || from.k === 'struct' ? n : this.convert(n, from, T.ulong));
    if (fromAddr) return this.convert(this.toInt(n), T.ulong, to);
    const f = from.k === 'enum' ? from.e.base : from;
    const t = to.k === 'enum' ? to.e.base : to;
    if (f.k === 'struct' || t.k === 'struct') return n;
    if (t.k === 'int' && t.kind === 'bool') {
      if (f.k === 'int' && f.kind === 'bool') return n;
      return this.toBool(n, f);
    }
    if (f.k === 'int' && t.k === 'int') {
      let x = n;
      if (f.size === 8 && t.size === 8) return n;
      if (f.size === 8) x = this.op('i32.wrap_i64', x);
      else if (t.size === 8) return this.op(f.signed ? 'i64.extend_i32_s' : 'i64.extend_i32_u', n);
      if (t.size >= 4) return x;
      // narrowing to 8 or 16 bits: a no-op when the value already fits the target's normalization
      if (f.size < 8 && ((f.signed === t.signed && f.size <= t.size) || (!f.signed && f.size < t.size))) return x;
      if (t.signed) return this.op(t.size === 1 ? 'i32.extend8_s' : 'i32.extend16_s', x);
      return this.op('i32.and', x, this.i32(t.size === 1 ? 0xff : 0xffff));
    }
    if (f.k === 'int' && t.k === 'float') {
      const src = f.size === 8 ? 'i64' : 'i32';
      return this.op(`${t.size === 4 ? 'f32' : 'f64'}.convert_${src}_${f.signed ? 's' : 'u'}`, n);
    }
    if (f.k === 'float' && t.k === 'int') {
      const dst = t.size === 8 ? 'i64' : 'i32';
      // the saturating truncation: C leaves out-of-range values undefined; this never traps
      const signed = t.signed || t.size < 4;
      const x = this.op(`${dst}.trunc_sat_${f.size === 4 ? 'f32' : 'f64'}_${signed ? 's' : 'u'}`, n);
      return t.size < 4 ? this.convert(x, T.int, t) : x;
    }
    if (f.k === 'float' && t.k === 'float') {
      if (f.size === t.size) return n;
      return this.op(t.size === 4 ? 'f32.demote_f64' : 'f64.promote_f32', n);
    }
    return n;
  },

  toBool(this: FuncLower, n: Value, f: CType): Value {
    const w = wt(f);
    if (w === 'i32' || w === 'ptr') return this.op('i32.ne', n, this.i32(0));
    if (w === 'i64') return this.op('i64.ne', n, this.i64(0n));
    if (w === 'f32') return this.op('f32.ne', n, this.b['f32.const'](0));
    return this.op('f64.ne', n, this.b['f64.const'](0n));
  },

  /** a condition: an i32 that is nonzero for true */
  cond(this: FuncLower, e: TExpr): Value {
    return this.at(e.pos, () => {
      if (e.k === 'not') return this.op('i32.eqz', this.cond(e.e));
      const n = this.gen(e);
      if (wt(e.type) === 'i32') return n;
      return this.toBool(n, e.type);
    });
  },

  /** branch on a condition: to t when it holds, else to f (`&&`, `||` and `!` as jumps, constants folded) */
  condBranch(this: FuncLower, e: TExpr, t: Block, f: Block): void {
    this.at(e.pos, () => {
      this.ensureOpen();
      const c = constValue(e);
      if (c && c.k === 'int') return this.jump(c.v !== 0n ? t : f);
      if (e.k === 'not') return this.condBranch(e.e, f, t);
      if (e.k === 'logic') {
        const mid = this.block(e.op === '&&' ? 'and' : 'or');
        if (e.op === '&&') this.condBranch(e.l, mid, f);
        else this.condBranch(e.l, t, mid);
        this.ssa.seal(mid);
        this.b.at(mid);
        return this.condBranch(e.r, t, f);
      }
      const v = this.cond(e);
      this.ensureOpen();
      this.br(v, t, f);
    });
  },

  /** a value that is 0 or 1 */
  bool01(this: FuncLower, e: TExpr): Value {
    if (e.k === 'bin' && ['==', '!=', '<', '>', '<=', '>='].includes(e.op)) return this.gen(e);
    if (e.k === 'not' || e.k === 'logic') return this.gen(e);
    return this.toBool(this.gen(e), e.type);
  },

  // ------------------------------------------------------------------ expressions
  gen(this: FuncLower, e: TExpr): Value {
    return this.at(e.pos, () => {
      this.ensureOpen();
      if (e.type.k === 'void') {
        this.genVoid_(e);
        this.ensureOpen();
        return this.i32(0); // no value: what a void expression's place holds (never read)
      }
      // an arithmetic constant expression (`N - 1`, `sizeof x * 8`, `(double)1 / 3`) is its value, as sema evaluates it
      // for initializers and case labels: computed once at translation time, in the expression's type
      if ((isInteger(e.type) || isFloat(e.type)) && e.k !== 'int' && e.k !== 'float') {
        const c = constValue(e);
        if (c && c.k !== 'addr') return this.coerce(this.gen_(c.k === 'int' ? { k: 'int', value: c.v, type: e.type, pos: e.pos } : { k: 'float', value: c.v, type: e.type, pos: e.pos }), wt(e.type));
      }
      // the value has the mid type of the expression's C type (a pointer computed as a number becomes a ptr again)
      return this.coerce(this.gen_(e), wt(e.type));
    });
  },

  gen_(this: FuncLower, e: TExpr): Value {
    const b = this.b;
    switch (e.k) {
      case 'int': {
        const w = wt(e.type);
        if (w === 'i64') return this.i64(e.value);
        if (w === 'f32' || w === 'f64') return this.floatConst(Number(e.value), w);
        return this.i32(Number(BigInt.asIntN(32, e.value)));
      }
      case 'float':
        return this.floatConst(e.value, wt(e.type));
      case 'str':
      case 'var':
      case 'deref':
      case 'member':
      case 'compound':
        return this.load(this.lvalue(e));
      case 'rval':
        return this.load(this.lvalue(e.e));
      case 'decay': {
        if (e.e.k === 'var' && e.e.sym.kind === 'func') {
          if (this.m.nullFuncs.has(e.e.sym)) return this.toPtr(this.i32(0));
          const slot = this.m.tableSlot.get(e.e.sym);
          if (slot === undefined) return fail(e.pos, `internal: no table slot for '${e.e.sym.name}'`);
          return b['func.addr']({ func: this.m.funcIndex.get(e.e.sym)!, index: slot });
        }
        const lv = this.lvalue(e.e);
        if (lv.k !== 'mem') return fail(e.pos, 'internal: decay of a non-memory object');
        return this.addrOf(lv);
      }
      case 'addr': {
        const lv = this.lvalue(e.e);
        if (lv.k !== 'mem') return fail(e.pos, 'internal: address of a register variable');
        return this.addrOf(lv);
      }
      case 'cast':
        return this.convert(this.gen(e.e), e.e.type, e.type);
      case 'bin':
        return this.binop(e.op, e.l, e.r, e.l.type);
      case 'ptradd': {
        const p = this.gen(e.p);
        if (e.vsize) {
          const idx = this.op('i32.mul', this.r(this.gen(e.i)), this.r(this.gen(e.vsize)));
          return this.ptrAdd(this.r(p), e.neg ? this.op('i32.sub', this.i32(0), idx) : idx);
        }
        if (e.i.k === 'int') {
          const d = Number(BigInt.asIntN(32, e.i.value)) * e.size;
          if (d === 0) return p;
          return this.ptrAdd(this.r(p), this.i32(e.neg ? -d : d));
        }
        const idx = this.scale(this.gen(e.i), e.size);
        return this.ptrAdd(this.r(p), e.neg ? this.op('i32.sub', this.i32(0), idx) : idx);
      }
      case 'ptrdiff': {
        const l = this.gen(e.l);
        const d = this.op('i32.sub', this.r(l), this.gen(e.r));
        if (e.vsize) return this.opf('i32.div_s', { exact: true }, d, this.r(this.gen(e.vsize)));
        if (e.size === 1) return d;
        // C defines the difference only when it is a whole number of elements: exact
        const k = this.i32(isPow2(e.size) ? Math.log2(e.size) : e.size);
        return this.opf(isPow2(e.size) ? 'i32.shr_s' : 'i32.div_s', { exact: true }, d, k);
      }
      case 'logic': {
        // the right operand's value, or the left one's verdict (0 for &&, 1 for ||), meet as a parameter
        const right = this.block(e.op === '&&' ? 'and' : 'or');
        const join = this.block('logic', ['i32']);
        const c = this.cond(e.l);
        this.ensureOpen();
        if (e.op === '&&') {
          this.b.br(c, right.to(), join.to(this.i32(0)));
        } else this.b.br(c, join.to(this.i32(1)), right.to());
        this.ssa.edgesOut();
        this.ssa.seal(right);
        b.at(right);
        const r = this.bool01(e.r);
        this.ensureOpen();
        this.jump(join, r);
        b.at(join);
        this.ssa.seal(join);
        return join.params[0] as Value;
      }
      case 'not': {
        const w = wt(e.e.type);
        const x = this.gen(e.e);
        if (w === 'i32' || w === 'ptr') return this.op('i32.eqz', x);
        if (w === 'i64') return this.op('i64.eqz', x);
        return this.op(w === 'f32' ? 'f32.eq' : 'f64.eq', x, w === 'f32' ? b['f32.const'](0) : b['f64.const'](0n));
      }
      case 'unop': {
        const w = wt(e.type);
        const x = this.gen(e.e);
        if (e.op === '-') {
          if (w === 'f32' || w === 'f64') return this.op(`${w}.neg`, x);
          return this.opf(`${w}.sub`, { nsw: this.nsw(e.type) }, w === 'i64' ? this.i64(0n) : this.i32(0), x);
        }
        return this.op(`${w}.xor`, x, w === 'i64' ? this.i64(-1n) : this.i32(-1));
      }
      case 'cond': {
        const ty = wt(e.type);
        const join = this.block('cond', [ty]);
        if (e.omitted) {
          // GNU `c ?: b`: c evaluated once, the condition and, converted to the result type, the value when nonzero
          const ct = e.c.type;
          const c = this.gen(e.c);
          const test = wt(ct) === 'i32' ? c : this.toBool(c, ct);
          const v = this.coerce(this.convert(c, ct, e.type), ty);
          const other = this.block('else');
          this.ensureOpen();
          this.b.br(test, join.to(v), other.to());
          this.ssa.edgesOut();
          this.ssa.seal(other);
          b.at(other);
          const vb = this.gen(e.b);
          this.ensureOpen();
          this.jump(join, this.coerce(vb, ty));
        } else {
          const then = this.block('then'),
            other = this.block('else');
          this.condBranch(e.c, then, other);
          this.ssa.seal(then);
          b.at(then);
          const va = this.gen(e.a);
          this.ensureOpen();
          this.jump(join, this.coerce(va, ty));
          this.ssa.seal(other);
          b.at(other);
          const vb = this.gen(e.b);
          this.ensureOpen();
          this.jump(join, this.coerce(vb, ty));
        }
        b.at(join);
        this.ssa.seal(join);
        return join.params[0] as Value;
      }
      case 'comma':
        if (!this.sjCommas.has(e)) this.genVoid(e.l);
        return this.gen(e.r);
      case 'assign':
        return this.assign(e, true)!;
      case 'opassign':
        return this.opassign(e, true)!;
      case 'incdec':
        return this.incdec(e, true)!;
      case 'call':
        return this.call(e) ?? this.i32(0);
      case 'va_arg':
        return this.vaArg(e.ap, e.of);
      case 'builtin':
        return this.builtin(e) ?? this.i32(0);
      case 'cplx':
        return this.cplx(e);
      case 'stmtexpr': {
        const mark = this.vla.length;
        for (const s of e.body) this.stmt(s);
        this.ensureOpen();
        const v = e.last ? this.gen(e.last) : this.i32(0);
        this.endVlaScope(mark);
        return v;
      }
      case 'va_start':
      case 'va_copy':
        this.genVoid_(e);
        return this.i32(0);
    }
  },

  /** the address an lvalue in memory designates (a member's or an element's is in its object: inbounds) */
  /**
   * complex arithmetic (sema's `cplx` nodes). A complex value is, as a struct's, the address of its two parts in
   * memory; a result is written into a slot of the frame. A product or quotient of two complex operands calls the
   * runtime's Annex G helper (its result through an sret pointer, as any function returning a complex)
   */
  cplx(this: FuncLower, e: TExpr & { k: 'cplx' }): Value {
    const b = this.b;
    /** an operand's parts: a complex one's from its address, or a real one (of the parts' type) and no imaginary part */
    const parts = (x: TExpr, pt: CType): [Value, Value | null] => {
      if (!isComplex(x.type)) return [this.r(this.gen(x)), null];
      const a = this.r(this.gen(x));
      return [this.loadNode(pt, a, 0), this.loadNode(pt, a, sizeOf(pt))];
    };
    const result = (pt: CType, re: Value, im: Value): Value => {
      const size = sizeOf(pt);
      const s = this.slot(2 * size, alignOf(pt));
      this.storeNode(pt, s.base, s.offset, re);
      this.storeNode(pt, s.base, s.offset + size, im);
      return this.addrOf({ k: 'mem', ...s, type: e.type, bits: null });
    };
    const a0 = e.args[0];
    if (e.op === 'make') {
      const pt = complexPart(e.type);
      return result(pt, this.r(this.gen(a0)), this.r(this.gen(e.args[1])));
    }
    const pa = isComplex(a0.type) ? complexPart(a0.type) : a0.type;
    const w = wt(pa);
    if (e.op === 'real' || e.op === 'imag') {
      const [re, im] = parts(a0, pa);
      return e.op === 'real' ? re : im!;
    }
    if (e.op === 'conv') {
      const to = complexPart(e.type);
      const [re, im] = parts(a0, pa);
      const tw = wt(to);
      const cv = (v: Value) => (tw === w ? v : this.op(tw === 'f64' ? 'f64.promote_f32' : 'f32.demote_f64', v));
      return result(to, cv(re), cv(im!));
    }
    if (e.op === 'neg' || e.op === 'conj') {
      const [re, im] = parts(a0, pa);
      return result(pa, e.op === 'neg' ? this.op(`${w}.neg`, re) : re, this.op(`${w}.neg`, im!));
    }
    const pt = complexPart(isComplex(a0.type) ? a0.type : e.args[1].type);
    const pw = wt(pt);
    const [ar, ai] = parts(a0, pt);
    const [br, bi] = parts(e.args[1], pt);
    switch (e.op) {
      case 'eq':
      case 'ne': {
        const zero = () => this.floatConst(0, pw);
        const r = this.op(`${pw}.${e.op}`, ar, br);
        const i = this.op(`${pw}.${e.op}`, ai ?? zero(), bi ?? zero());
        return this.op(e.op === 'eq' ? 'i32.and' : 'i32.or', r, i);
      }
      case 'add':
      case 'sub': {
        const op = `${pw}.${e.op}`;
        const im = ai && bi ? this.op(op, ai, bi) : ai ? ai : e.op === 'add' ? bi! : this.op(`${pw}.neg`, bi!);
        return result(pt, this.op(op, ar, br), im);
      }
      case 'mul':
      case 'div': {
        if (!ai || !bi) {
          // a real factor or divisor scales both parts
          if (e.op === 'mul' && !ai) return result(pt, this.op(`${pw}.mul`, ar, br), this.op(`${pw}.mul`, ar, bi!));
          if (!bi) return result(pt, this.op(`${pw}.${e.op}`, ar, br), this.op(`${pw}.${e.op}`, ai!, br));
        }
        const h = e.helper!;
        const ht = h.type as CType & { k: 'func' };
        const size = sizeOf(ht.ret);
        const s = this.slot(size, alignOf(ht.ret));
        const sret = this.addrOf({ k: 'mem', ...s, type: ht.ret, bits: null });
        const hp = complexPart(ht.ret);
        const cv = (v: Value) => (wt(hp) === pw ? v : this.op(wt(hp) === 'f64' ? 'f64.promote_f32' : 'f32.demote_f64', v));
        b.call(this.r(sret), cv(ar), cv(ai!), cv(br), cv(bi!), { func: this.m.funcIndex.get(h)!, ty: '' });
        if (wt(hp) === pw) return sret;
        const re = this.op(pw === 'f64' ? 'f64.promote_f32' : 'f32.demote_f64', this.loadNode(hp, sret, 0));
        const im = this.op(pw === 'f64' ? 'f64.promote_f32' : 'f32.demote_f64', this.loadNode(hp, sret, sizeOf(hp)));
        return result(pt, re, im);
      }
    }
    return fail(e.pos, `internal: complex operation ${e.op}`);
  },

  /** index * size, for pointer arithmetic */
  scale(this: FuncLower, idx: Value, size: number): Value {
    if (size === 1) return idx;
    if (isPow2(size)) return this.op('i32.shl', idx, this.i32(Math.log2(size)));
    return this.op('i32.mul', idx, this.i32(size));
  },

  binop(this: FuncLower, op: string, le: TExpr, re: TExpr, t: CType): Value {
    const l = this.gen(le);
    const r = this.gen(re);
    return this.binopValues(op, this.r(l), r, t, re.type);
  },

  /** a binary op on values already computed, in type t (the right operand's type rt, for shifts) */
  binopValues(this: FuncLower, op: string, l0: Value, r0: Value, t: CType, rt: CType): Value {
    // pointers are compared as the numbers they are
    const w = wt(t) === 'ptr' ? 'i32' : wt(t);
    let l = this.toInt(l0),
      r = this.toInt(r0);
    const fl = w === 'f32' || w === 'f64';
    const signed = t.k === 'ptr' ? false : fl ? true : intOf(t).signed;
    const su = signed ? '_s' : '_u';
    if (op === '<<' || op === '>>') {
      // the count has its own promoted type; mid wants the shifted operand's
      const rw = wt(rt);
      if (rw !== w) r = w === 'i64' ? this.op('i64.extend_i32_u', r) : this.op('i32.wrap_i64', r);
      return this.op(op === '<<' ? `${w}.shl` : `${w}.shr${su}`, l, r);
    }
    const map: Record<string, string> = fl
      ? { '+': 'add', '-': 'sub', '*': 'mul', '/': 'div', '==': 'eq', '!=': 'ne', '<': 'lt', '>': 'gt', '<=': 'le', '>=': 'ge' }
      : {
          '+': 'add', '-': 'sub', '*': 'mul', '/': `div${su}`, '%': `rem${su}`, '&': 'and', '|': 'or', '^': 'xor', '==': 'eq',
          '!=': 'ne', '<': `lt${su}`, '>': `gt${su}`, '<=': `le${su}`, '>=': `ge${su}`,
        };
    const name = map[op];
    if (!name) throw new Error(`internal: no mid op for '${op}' on ${w}`);
    if (op === '+' || op === '-' || op === '*') return this.opf(`${w}.${name}`, { nsw: !fl && this.nsw(t) }, l, r);
    return this.op(`${w}.${name}`, l, r);
  },

  assign(this: FuncLower, e: TExpr & { k: 'assign' }, want: boolean): Value | null {
    const lv = this.lvalue(e.l);
    if (e.l.type.k === 'struct') {
      const size = sizeOf(e.l.type);
      if (lv.k !== 'mem') return fail(e.pos, 'internal: struct in a register');
      const src = this.gen(e.r);
      this.copy(this.addrOf(lv), src, size);
      return want ? this.addrOf(lv) : null;
    }
    const v = this.gen(e.r);
    this.store(lv, v);
    if (!want) return null;
    return lv.k === 'mem' && lv.bits ? this.bitsValue(lv, this.r(v)) : this.r(v);
  },

  /** l op= r, and ++/--: read, compute, write; the value is the new (or, for post, old) value */
  rmw(this: FuncLower, lv: LV, compute: (old: Value) => Value, want: boolean, post: boolean): Value | null {
    const old = this.load(lv);
    const nv = compute(old);
    this.store(lv, nv);
    if (!want) return null;
    if (post) return this.r(old);
    return lv.k === 'mem' && lv.bits ? this.bitsValue(lv, this.r(nv)) : this.r(nv);
  },

  opassign(this: FuncLower, e: TExpr & { k: 'opassign' }, want: boolean): Value | null {
    const lt = e.l.type;
    // a right operand with effects is evaluated before the left operand is read, as GCC and clang order it (C leaves
    // the order unspecified; gcc torture pr58943: `x[0] |= f()` where f changes x[0])
    const first = mayHaveEffects(e.r) ? this.gen(e.r) : null;
    const lv = this.lvalue(e.l);
    if (lt.k === 'ptr') {
      return this.rmw(
        lv,
        old => {
          const idx = this.scale(first ? this.r(first) : this.gen(e.r), e.size);
          return this.ptrAdd(old, e.op === '+' ? idx : this.op('i32.sub', this.i32(0), idx));
        },
        want,
        false,
      );
    }
    return this.rmw(
      lv,
      old => {
        const a = this.convert(old, lt, e.ct);
        const r = first ? this.r(first) : this.gen(e.r);
        const res = this.binopValues(e.op, this.r(a), r, e.ct, e.r.type);
        return this.convert(res, e.ct, lt);
      },
      want,
      false,
    );
  },

  incdec(this: FuncLower, e: TExpr & { k: 'incdec' }, want: boolean): Value | null {
    const lv = this.lvalue(e.l);
    const t = e.l.type;
    const w = wt(t);
    return this.rmw(
      lv,
      old => {
        if (t.k === 'int' && t.kind === 'bool') {
          // ++b is 1; --b flips (b - 1 converted back to _Bool)
          return e.delta > 0 ? this.i32(1) : this.op('i32.ne', this.op('i32.sub', old, this.i32(1)), this.i32(0));
        }
        if (w === 'f32' || w === 'f64') return this.op(`${w}.add`, old, this.floatConst(e.delta, w));
        if (w === 'i64') return this.opf('i64.add', { nsw: this.nsw(t) }, old, this.i64(BigInt(e.delta)));
        if (t.k === 'ptr') return this.ptrAdd(old, this.i32(e.delta));
        const pt = promoteInt(t);
        return this.convert(this.opf('i32.add', { nsw: this.nsw(pt) }, old, this.i32(e.delta)), pt, t);
      },
      want,
      e.post,
    );
  },

  /** a call; its value (a struct's address for a struct result), or null without one */
  call(this: FuncLower, e: TExpr & { k: 'call' }): Value | null {
    const b = this.b;
    const m = this.m;
    // the callee's own type when it is known (a call through an unprototyped declaration)
    const ft = e.sym ? (m.canon(e.sym).type as CType & { k: 'func' }) : e.ft;
    const args: Value[] = [];
    let sret: { base: Value; offset: number } | null = null;
    if (ft.ret.k === 'struct') {
      sret = this.slot(sizeOf(ft.ret), alignOf(ft.ret));
      args.push(this.addrOf({ k: 'mem', ...sret, type: ft.ret, bits: null }));
    }
    const fixed = ft.proto ? ft.params.length : e.ft.proto ? e.ft.params.length : e.args.length;
    const extra: { a: TExpr; v: Value }[] = [];
    e.args.forEach((a, i) => {
      if (i < fixed) {
        const pt = ft.proto ? ft.params[i] : a.type;
        let n = this.gen(a);
        if (a.type.k === 'struct') {
          // by value: a copy in the caller's frame, passed by address
          const size = sizeOf(a.type);
          const s = this.slot(size, alignOf(a.type));
          const lv = { k: 'mem' as const, ...s, type: a.type, bits: null };
          this.copy(this.addrOf(lv), n, size);
          n = this.addrOf(lv);
        } else if (ft.proto && vt(pt) !== vt(a.type)) n = this.convert(n, a.type, pt);
        args.push(n);
      } else if (ft.variadic || !ft.proto) extra.push({ a, v: this.gen(a) });
      else this.genVoid(a); // more arguments than the definition takes: evaluated for their effects
    });
    // a definition in another unit that takes more parameters than this call passes (`main(argc, argv, envp)`
    // called by _start): the missing ones are zero
    if (ft.proto && e.args.length < ft.params.length) for (const pt of ft.params.slice(e.args.length)) args.push(this.zero(wt(pt)));
    // (a call's arguments may be ptr or i32 where the callee takes the other: wasm32 makes them the same)
    if (ft.variadic) {
      if (!extra.length) args.push(this.zero('ptr'));
      else {
        // the variadic arguments, each at the next offset aligned to its alignment, in a buffer in the frame
        const offs: number[] = [];
        let size = 0;
        for (const { a } of extra) {
          const al = vaAlign(a.type);
          size = Math.ceil(size / al) * al;
          offs.push(size);
          size += a.type.k === 'struct' ? sizeOf(a.type) : Math.max(sizeOf(a.type), 4);
        }
        const buf = this.slot(size, 16);
        extra.forEach(({ a, v }, k) => {
          if (a.type.k === 'struct') this.copy(this.addrOf({ k: 'mem', base: buf.base, offset: buf.offset + offs[k], type: a.type, bits: null }), v, sizeOf(a.type));
          else this.storeNode(a.type, buf.base, buf.offset + offs[k], v);
        });
        args.push(this.addrOf({ k: 'mem', ...buf, type: T.char, bits: null }));
      }
    } else if (extra.length && !ft.proto) for (const { v } of extra) args.push(v);
    const sig = m.msig(ft);
    let result: Value | null = null;
    let unwinds: boolean;
    if (e.sym && e.f.k === 'decay' && e.f.e.k === 'var' && m.funcIndex.has(e.sym)) {
      // an unprototyped call whose argument count differs from the definition's
      while (args.length > sig.params.length) args.pop();
      while (args.length < sig.params.length) args.push(this.zero(sig.params[args.length]));
      const callv = b.call(...args.map(a => this.r(a)), { func: m.funcIndex.get(e.sym)!, ty: sig.results.join(',') });
      unwinds = m.unwinds.has(e.sym);
      // a definition in another unit whose result differs from this unit's declaration (`void main()`), in Wasm's
      // types (a pointer and an int are the same there)
      // (the call site's declared result, not e.type: a struct result used as an address has a pointer type there)
      const want = e.ft.ret.k === 'void' || e.ft.ret.k === 'struct' ? null : vt(e.ft.ret);
      const got = sig.results.length ? (sig.results[0] === 'ptr' ? 'i32' : sig.results[0]) : null;
      if (want !== got && e.ft.ret.k !== 'struct' && ft.ret.k !== 'struct') result = want ? this.zero(want) : null;
      else result = got ? callv : null;
    } else {
      const ift = e.ft.proto ? e.ft : { ...e.ft, params: e.args.map(a => a.type), proto: true };
      const fsig = m.sig(ift);
      const callee = this.gen(e.f);
      const callv = b.call_indirect(...args.map(a => this.r(a)), callee, { sig: m.typeIndex(fsig.params, fsig.results), table: 0, ty: m.msig(ift).results.join(',') });
      unwinds = m.unwindTypes.has(`${fsig.params.join(',')}>${fsig.results.join(',')}`);
      m.indirect = true;
      result = fsig.results.length ? callv : null;
    }
    if (unwinds) this.unwindTest();
    if (sret) return this.addrOf({ k: 'mem', ...sret, type: ft.ret, bits: null });
    return result;
  },

  vaArg(this: FuncLower, ap: TExpr, t: CType): Value {
    const lv = this.lvalue(ap);
    const al = vaAlign(t);
    let cur = this.load(lv);
    if (al > 4) cur = this.toPtr(this.op('i32.and', this.op('i32.add', cur, this.i32(al - 1)), this.i32(-al)));
    // the caller puts each argument at an offset aligned to 4 at least, so a struct's slot is its size rounded up to 4
    const size = t.k === 'struct' ? Math.ceil(sizeOf(t) / 4) * 4 : Math.max(sizeOf(t), 4);
    // (the next argument's place: past the last one, the pointer is no longer in the caller's buffer)
    this.store(lv, this.ptrAdd(cur, this.i32(size), true));
    return t.k === 'struct' ? cur : this.loadNode(t, cur, 0);
  },

  /** an expression evaluated for its side effects only */
  genVoid(this: FuncLower, e: TExpr): void {
    this.at(e.pos, () => {
      this.ensureOpen();
      this.genVoid_(e);
    });
  },

  genVoid_(this: FuncLower, e: TExpr): void {
    switch (e.k) {
      case 'assign':
        return void this.assign(e, false);
      case 'opassign':
        return void this.opassign(e, false);
      case 'incdec':
        return void this.incdec(e, false);
      case 'comma':
        if (!this.sjCommas.has(e)) this.genVoid(e.l);
        return this.genVoid(e.r);
      case 'cast':
        if (e.type.k === 'void' || isInteger(e.type) || e.type.k === 'ptr' || isFloat(e.type)) return this.genVoid(e.e);
        break;
      case 'cond': {
        if (e.omitted) {
          const ct = e.c.type;
          const c = this.gen(e.c);
          const test = wt(ct) === 'i32' ? c : this.toBool(c, ct);
          const other = this.block('else'),
            join = this.block('join');
          this.ensureOpen();
          this.br(test, join, other);
          this.ssa.seal(other);
          this.b.at(other);
          this.genVoid(e.b);
          this.enterSealed(join);
          return;
        }
        const then = this.block('then'),
          other = this.block('else'),
          join = this.block('join');
        this.condBranch(e.c, then, other);
        this.ssa.seal(then);
        this.b.at(then);
        this.genVoid(e.a);
        if (this.open) this.jump(join);
        this.ssa.seal(other);
        this.b.at(other);
        this.genVoid(e.b);
        this.enterSealed(join);
        return;
      }
      case 'logic': {
        const right = this.block(e.op === '&&' ? 'and' : 'or'),
          join = this.block('join');
        if (e.op === '&&') this.condBranch(e.l, right, join);
        else this.condBranch(e.l, join, right);
        this.ssa.seal(right);
        this.b.at(right);
        this.genVoid(e.r);
        this.enterSealed(join);
        return;
      }
      case 'stmtexpr': {
        const mark = this.vla.length;
        for (const s of e.body) this.stmt(s);
        if (e.last) this.genVoid(e.last);
        this.endVlaScope(mark);
        return;
      }
      case 'int':
      case 'float':
      case 'str':
        return;
      case 'var':
      case 'rval':
        if (e.type.k === 'struct' || (e.k === 'rval' && e.e.k === 'var')) return;
        break;
      case 'va_start': {
        if (!this.vaPtr) return fail(e.pos, "'va_start' used in function with fixed arguments");
        const lv = this.lvalue(e.ap);
        return this.store(lv, this.vaPtr);
      }
      case 'va_copy': {
        const lv = this.lvalue(e.d);
        return this.store(lv, this.gen(e.s));
      }
      case 'builtin':
        this.builtin(e);
        return;
      case 'call':
        this.call(e);
        return;
    }
    if (e.type.k === 'void') {
      // what remains of void type: a builtin or call above, or casts of them
      this.gen_(e);
      return;
    }
    this.gen_(e);
  },
};

const promoteInt = (t: CType): CType => (t.k === 'int' && t.rank < 3 ? T.int : t.k === 'enum' ? t.e.base : t);
