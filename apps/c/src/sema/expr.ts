// expr.ts — Sema's expressions (a part of the `Sema` class, attached in sema.ts): every expression typed, with its
// implicit conversions made explicit casts (integer promotions, the usual arithmetic conversions, assignment
// conversions, decay); lvalues and values, pointer arithmetic, complex arithmetic, assignment, calls (prototyped and
// not, variadic arguments promoted). Constant expressions are folded by const.ts; a call of a builtin is typed by
// builtins.ts.

import { fail } from '../diag.ts';
import type { Pos } from '../diag.ts';
import type { Decl, Expr, Stmt } from '../front/ast.ts';
import {
  PTRDIFF_T, SIZE_T, T, WCHAR_T, alignOf, arrayOf, complexOf, complexPart, isComplex, runtimeSized, commonType,
  compatible, findField, intOf, isArith, isComplete, isFloat, isInteger, isScalar, promote, ptr, sizeOf, qualify,
  typeStr, unqual, toF32, fnType,
} from './types.ts';
import type { CType } from './types.ts';
import type { Sym, TExpr, TStmt } from './tast.ts';
import { bigToF32, constValue, wrapInt } from './const.ts';
import type { Sema } from './sema.ts';

export const exprMethods = {
  /** an expression as a value: lvalues are loaded, arrays and functions decay */
  value(this: Sema, e: Expr): TExpr {
    return this.rvalue(this.expr(e));
  },

  rvalue(this: Sema, t: TExpr): TExpr {
    if (!isLvalue(t)) return t;
    if (t.type.k === 'array') return { k: 'decay', e: t, type: ptr(t.type.of), pos: t.pos };
    if (t.type.k === 'func') {
      if (t.k === 'var') t.sym.tableRef = true;
      return { k: 'decay', e: t, type: ptr(t.type), pos: t.pos };
    }
    // the value of an lvalue has the unqualified type (6.3.2.1p2)
    const r: TExpr = { k: 'rval', e: t, type: unqual(t.type), pos: t.pos };
    const p = this.bitFieldPromotion(t);
    return p ? this.convert(r, p) : r;
  },

  /**
   * A bit-field whose values all fit an int is read as an int, whatever its declared type (C11 6.3.1.1p2 for int and
   * unsigned bit-fields, GCC's rule for the others): `unsigned u:3` and `unsigned long long v:3` promote to int. The
   * type its value has (as an operand, and as the value of an assignment to it), or null for any other lvalue.
   */
  bitFieldPromotion(this: Sema, t: TExpr): CType | null {
    if (t.k === 'member' && t.field.bits && isInteger(t.type) && unqual(t.type) !== T.int && unqual(t.type) !== T.bool) {
      const w = t.field.bits.width;
      if (w < 32 || (w === 32 && intOf(t.type).signed)) return T.int;
    }
    return null;
  },

  /** convert a value to type `to` (a no-op when the types agree); the result is unqualified */
  convert(this: Sema, e: TExpr, to: CType): TExpr {
    to = unqual(to);
    if (e.type === to) return e;
    if (to.k === 'void') return { k: 'cast', e, type: to, pos: e.pos };
    // complex types (C11 6.3.1.6, 6.3.1.7): a real value is the real part; a complex value converted to a real type
    // loses its imaginary part, to _Bool it is whether either part is not zero
    if (isComplex(to)) {
      // (a value made of two parts converts part by part, which keeps a constant one constant)
      if (e.k === 'cplx' && e.op === 'make') return { ...e, args: e.args.map(a => this.convert(a, complexPart(to))), type: to };
      if (isComplex(e.type)) return { k: 'cplx', op: 'conv', args: [e], type: to, pos: e.pos };
      const part = complexPart(to);
      return { k: 'cplx', op: 'make', args: [this.convert(e, part), this.convert({ k: 'int', value: 0n, type: T.int, pos: e.pos }, part)], type: to, pos: e.pos };
    }
    if (isComplex(e.type) && isArith(to)) {
      if (to.k === 'int' && to.kind === 'bool') return { k: 'cplx', op: 'ne', args: [e, this.convert({ k: 'int', value: 0n, type: T.int, pos: e.pos }, complexPart(e.type))], type: T.int, pos: e.pos };
      return this.convert({ k: 'cplx', op: 'real', args: [e], type: complexPart(e.type), pos: e.pos }, to);
    }
    if (to.k === 'struct' && e.type.k === 'struct' && e.type.s === to.s) return e;
    if (to.k === 'enum' && e.type.k === 'enum' && e.type.e === to.e) return e;
    // fold constant conversions of integer constants right away (keeps constant expressions simple)
    if (e.k === 'int' && (isInteger(to) || to.k === 'ptr')) return { k: 'int', value: wrapInt(e.value, to), type: to, pos: e.pos };
    if (e.k === 'int' && isFloat(to)) return { k: 'float', value: to.size === 4 ? bigToF32(e.value) : Number(e.value), type: to, pos: e.pos };
    if (e.k === 'float' && isFloat(to)) return { k: 'float', value: to.size === 4 ? toF32(e.value) : e.value, type: to, pos: e.pos };
    return { k: 'cast', e, type: to, pos: e.pos };
  },

  isNullConst(this: Sema, e: TExpr): boolean {
    let x = e;
    while (x.k === 'cast' && (x.type.k === 'ptr' && x.type.to.k === 'void')) x = x.e;
    if (!isInteger(x.type) && !(x.type.k === 'ptr' && x.type.to.k === 'void')) return false;
    const c = constValue(x);
    return !!c && c.k === 'int' && c.v === 0n;
  },

  /** the conversion "as if by assignment" (6.5.16.1), with the checks that matter */
  assignConv(this: Sema, e: TExpr, to: CType, pos: Pos, what: string): TExpr {
    const from = e.type;
    if ((isComplex(to) || isArith(to)) && (isComplex(from) || isArith(from)) && (isComplex(to) || isComplex(from))) return this.convert(e, to);
    if (to.k === 'struct' || from.k === 'struct') {
      if (to.k === 'struct' && from.k === 'struct' && to.s === from.s) return e;
      return fail(pos, `${what} '${typeStr(to)}' with an expression of incompatible type '${typeStr(from)}'`);
    }
    if (isArith(to) && isArith(from)) return this.convert(e, to);
    if (to.k === 'ptr') {
      if (from.k === 'ptr') return this.convert(e, to);
      if (isInteger(from)) {
        if (!this.isNullConst(e)) this.warn(pos, `incompatible integer to pointer conversion ${what} '${typeStr(to)}' with an expression of type '${typeStr(from)}'`);
        return this.convert(e, to);
      }
    }
    if (to.k === 'int' && to.kind === 'bool' && from.k === 'ptr') return this.convert(e, to);
    if (isInteger(to) && from.k === 'ptr') {
      this.warn(pos, `incompatible pointer to integer conversion ${what} '${typeStr(to)}' with an expression of type '${typeStr(from)}'`);
      return this.convert(e, to);
    }
    return fail(pos, `${what} '${typeStr(to)}' with an expression of incompatible type '${typeStr(from)}'`);
  },

  markAddr(this: Sema, e: TExpr): void {
    let x = e;
    while (x.k === 'member') x = x.e;
    if (x.k === 'var' && x.sym.kind === 'var') x.sym.addrTaken = true;
    if (x.k === 'var' && x.sym.kind === 'func') x.sym.tableRef = true;
  },

  intConst(this: Sema, e: Expr): bigint {
    const te = this.value(e);
    if (!isInteger(te.type)) fail(e.pos, 'integer constant expression must have integer type');
    const c = constValue(te);
    if (!c || c.k !== 'int') return fail(e.pos, 'expression is not an integer constant expression');
    return c.v;
  },

  expr(this: Sema, e: Expr): TExpr {
    const pos = e.pos;
    switch (e.k) {
      case 'int': {
        const type = intLiteralType(e);
        return { k: 'int', value: wrapInt(e.value, type), type, pos };
      }
      case 'float': {
        const ft = e.suffix === 'f' ? T.float : e.suffix === 'l' ? T.ldouble : T.double;
        const v: TExpr = { k: 'float', value: e.value, type: ft, pos };
        // an imaginary constant: 0 + v·i
        if (e.imag) return { k: 'cplx', op: 'make', args: [{ k: 'float', value: 0, type: ft, pos }, v], type: complexOf(ft), pos };
        return v;
      }
      case 'char':
        return {
          k: 'int', value: BigInt(e.value),
          type: e.prefix === '' ? T.int : e.prefix === 'u' ? T.ushort : e.prefix === 'U' ? T.uint : WCHAR_T, pos,
        };
      case 'str': {
        const lit = this.strLitOf(e);
        const et = e.prefix === '' ? T.char : e.prefix === 'u' ? T.ushort : e.prefix === 'U' ? T.uint : WCHAR_T;
        return { k: 'str', lit, type: arrayOf(et, lit.units.length), pos };
      }
      case 'ident': {
        const s = this.lookup(e.name);
        if (!s) {
          if (e.name === '__func__' || e.name === '__FUNCTION__' || e.name === '__PRETTY_FUNCTION__') {
            const f = this.lookup('__func__');
            if (f) return { k: 'var', sym: f, type: f.type, pos };
          }
          return fail(pos, `use of undeclared identifier '${e.name}'`);
        }
        if (s.kind === 'typedef') fail(pos, `unexpected type name '${e.name}': expected expression`);
        if (s.kind === 'enumconst') return { k: 'int', value: s.value, type: T.int, pos };
        return { k: 'var', sym: s, type: s.type, pos };
      }
      case 'binary':
        return this.binary(e.op, e.l, e.r, pos);
      case 'assign':
        return this.assign(e.op, e.l, e.r, pos);
      case 'unary':
        return this.unary(e.op, e.e, pos);
      case 'postfix': {
        const l = this.expr(e.e);
        return this.incdec(l, true, e.op === '++' ? 1 : -1, pos);
      }
      case 'cond':
        return this.conditional(e, pos);
      case 'comma': {
        const l = this.value(e.l);
        const r = this.value(e.r);
        return { k: 'comma', l, r, type: r.type, pos };
      }
      case 'call':
        return this.call(e, pos);
      case 'index': {
        let a = this.value(e.a),
          i = this.value(e.i);
        if (isInteger(a.type) && i.type.k === 'ptr') [a, i] = [i, a];
        if (a.type.k !== 'ptr') fail(pos, 'subscripted value is not an array, pointer, or vector');
        if (!isInteger(i.type)) fail(pos, 'array subscript is not an integer');
        const elem = (a.type as CType & { k: 'ptr' }).to;
        if (!isComplete(elem) && elem.k !== 'void') fail(pos, `subscript of pointer to incomplete type '${typeStr(elem)}'`);
        const p = this.ptrAdd(a, i, false, pos);
        return { k: 'deref', e: p, type: elem, pos };
      }
      case 'member': {
        let base: TExpr;
        let st: CType;
        if (e.arrow) {
          const p = this.value(e.e);
          if (p.type.k !== 'ptr' || p.type.to.k !== 'struct') fail(pos, `member reference type '${typeStr(p.type)}' is not a pointer to a struct or union`);
          st = (p.type as CType & { k: 'ptr' }).to;
          base = { k: 'deref', e: p, type: st, pos };
        } else {
          base = this.expr(e.e);
          st = base.type;
          if (st.k !== 'struct') fail(pos, `member reference base type '${typeStr(st)}' is not a structure or union`);
          if (!isLvalue(base)) {
            // a member of an rvalue struct (a call's result): the value lives in a temporary; its address is the value
            base = { k: 'deref', e: { ...base, type: ptr(st) } as TExpr, type: st, pos };
          }
        }
        const s = (st as CType & { k: 'struct' }).s;
        if (!s.complete) fail(pos, `incomplete definition of type '${typeStr(st)}'`);
        const r = findField(s, e.name);
        if (!r) return fail(pos, `no member named '${e.name}' in '${typeStr(st)}'`);
        // a member of a volatile struct is volatile
        return { k: 'member', e: base, field: r.field, offset: r.offset, type: qualify(r.field.type, { volatile: !!st.volatile }), pos };
      }
      case 'cast': {
        const to = this.typeName(e.type);
        const v = this.value(e.e);
        if (to.k === 'void') return { k: 'cast', e: v, type: to, pos };
        if (to.k === 'struct' && v.type.k === 'struct' && to.s === v.type.s) return v;
        if ((isComplex(to) && (isArith(v.type) || isComplex(v.type))) || (isComplex(v.type) && isArith(to))) return this.convert(v, to);
        if (!isScalar(to)) fail(pos, `used type '${typeStr(to)}' where arithmetic or pointer type is required`);
        if (!isScalar(v.type)) fail(pos, `operand of type '${typeStr(v.type)}' where arithmetic or pointer type is required`);
        if (isFloat(to) && v.type.k === 'ptr') fail(pos, `pointer cannot be cast to type '${typeStr(to)}'`);
        if (isFloat(v.type) && to.k === 'ptr') fail(pos, `operand of type '${typeStr(v.type)}' cannot be cast to a pointer type`);
        const c = this.convert(v, to);
        return c === v ? { k: 'cast', e: v, type: to, pos } : c;
      }
      case 'sizeof':
      case 'alignof': {
        let t: CType;
        if (e.type) t = this.typeName(e.type);
        else {
          const x = this.expr(e.e!);
          t = x.type;
          if (x.k === 'member' && x.field.bits) fail(pos, "invalid application of 'sizeof' to bit-field");
        }
        if (t.k === 'func') fail(pos, `invalid application of '${e.k}' to a function type`);
        if (!isComplete(t) && t.k !== 'void') fail(pos, `invalid application of '${e.k}' to an incomplete type '${typeStr(t)}'`);
        if (e.k === 'sizeof' && runtimeSized(t)) return this.sizeExpr(t, pos);
        return { k: 'int', value: BigInt(e.k === 'sizeof' ? sizeOf(t, pos) : alignOf(t, pos)), type: SIZE_T, pos };
      }
      case 'compound':
        return this.compoundLiteral(e, pos);
      case 'generic': {
        // C11 6.5.1.1 with DR 481: the controlling expression is lvalue-converted (no top-level qualifiers), so an
        // association with a top-level qualifier never matches. CType keeps no qualifiers below the top level, so a
        // pointer association is selected only when neither it nor the controlling expression has any there (C3);
        // otherwise the selection is refused rather than guessed (c-testsuite 00219). An association that is not
        // compatible even with qualifiers ignored is not compatible with them.
        const c = this.value(e.e);
        let dflt: Expr | null = null;
        for (const a of e.assocs) {
          if (!a.type) {
            dflt = a.e;
            continue;
          }
          if (this.topQualified(a.type.spec, a.type.decl)) continue;
          const t = this.typeName(a.type);
          if (!compatible(t, c.type)) continue;
          if (t.k === 'ptr' && (this.innerQuals(a.type.spec, a.type.decl) || !this.qualsKnown(e.e)))
            fail(
              a.type.pos,
              `_Generic on pointer types whose pointed-to qualifiers matter ('${typeStr(t)}' against '${typeStr(c.type)}'): ctk-c's types do not keep qualifiers below the top level, so it cannot tell 'const T *' from 'T *'`,
            );
          return this.expr(a.e);
        }
        if (!dflt) return fail(pos, `controlling expression type '${typeStr(c.type)}' not compatible with any generic association type`);
        return this.expr(dflt);
      }
      case 'va_arg': {
        const ap = this.expr(e.ap);
        const t = this.typeName(e.type);
        return { k: 'va_arg', ap, of: t, type: t, pos };
      }
      case 'typescompat':
        // (types carry no qualifiers, so `const int` and `int` compare equal, as GCC's builtin wants; qualifiers below
        // the top level do count, and ctk-c cannot see them: refused, C3)
        for (const x of [e.a, e.b])
          if (this.innerQuals(x.spec, x.decl))
            fail(x.pos, `__builtin_types_compatible_p with a qualifier below the top level of a type: ctk-c's types do not keep qualifiers, so it cannot tell 'const T *' from 'T *'`);
        return { k: 'int', value: compatible(this.typeName(e.a), this.typeName(e.b)) ? 1n : 0n, type: T.int, pos };
      case 'offsetof': {
        let t = this.typeName(e.type);
        let off = 0;
        for (const d of e.path) {
          if (d.k === 'field') {
            if (t.k !== 'struct') return fail(d.pos, `offsetof requires struct, union, or class type, '${typeStr(t)}' invalid`);
            const r = findField(t.s, d.name);
            if (!r) return fail(d.pos, `no member named '${d.name}' in '${typeStr(t)}'`);
            off += r.offset;
            t = r.field.type;
          } else {
            if (t.k !== 'array') return fail(d.pos, 'offsetof of a non-array type');
            off += Number(this.intConst(d.index)) * sizeOf(t.of);
            t = t.of;
          }
        }
        return { k: 'int', value: BigInt(off), type: SIZE_T, pos };
      }
      case 'stmtexpr': {
        if (!this.fn) fail(pos, 'statement expression not allowed at file scope');
        this.push();
        const items: TStmt[] = [];
        let last: TExpr | null = null;
        e.body.items.forEach((it, k) => {
          if (k === e.body.items.length - 1 && it.k === 'expr') last = this.value((it as Stmt & { k: 'expr' }).e);
          else if (it.k === 'decl' || it.k === 'static_assert') items.push(...this.decl(it as Decl, false));
          else items.push(this.stmt(it as Stmt));
        });
        this.pop();
        return { k: 'stmtexpr', body: items, last, type: last ? (last as TExpr).type : T.void, pos };
      }
    }
  },

  /** p + i or p - i: i converted to a 32-bit int (ptrdiff_t), scaled by the element size in codegen */
  ptrAdd(this: Sema, p: TExpr, i: TExpr, neg: boolean, pos: Pos): TExpr {
    const pt = p.type as CType & { k: 'ptr' };
    if (pt.to.k === 'func') this.warn(pos, 'arithmetic on a pointer to a function type');
    const idx = this.convert(i, intOf(i.type).signed ? PTRDIFF_T : SIZE_T);
    if (runtimeSized(pt.to)) return { k: 'ptradd', p, i: idx, size: 0, neg, vsize: this.sizeExpr(pt.to, pos), type: p.type, pos };
    const size = pt.to.k === 'void' || pt.to.k === 'func' ? 1 : isComplete(pt.to) ? sizeOf(pt.to) : fail(pos, `arithmetic on a pointer to an incomplete type '${typeStr(pt.to)}'`);
    return { k: 'ptradd', p, i: idx, size, neg, type: p.type, pos };
  },

  /** the size in bytes of a type whose size may be known only at run time (a variable length array), as a size_t */
  sizeExpr(this: Sema, t: CType, pos: Pos): TExpr {
    if (!runtimeSized(t)) return { k: 'int', value: BigInt(sizeOf(t, pos)), type: SIZE_T, pos };
    const a = t as CType & { k: 'array' };
    const n: TExpr = a.vla ?? { k: 'int', value: BigInt(a.n ?? 0), type: SIZE_T, pos };
    return { k: 'bin', op: '*', l: n, r: this.sizeExpr(a.of, pos), type: SIZE_T, pos };
  },

  /**
   * + - * / == != with a complex operand (C11 6.3.1.8, Annex G.5): the parts' type is the common real type of the two
   * operands' real types. A real operand stays real (`x * z` multiplies both parts by x, as Annex G asks, instead of
   * computing with a zero imaginary part, which an infinity would turn into a NaN); a product or quotient of two
   * complex operands calls Annex G's algorithm
   */
  complexBinary(this: Sema, op: string, l: TExpr, r: TExpr, pos: Pos): TExpr {
    const real = (t: CType): CType => (isComplex(t) ? complexPart(t) : t);
    /** a real operand's value and no imaginary part, a complex one made of its parts, else null */
    const parts = (x: TExpr): [TExpr, TExpr | null] | null =>
      !isComplex(x.type) ? [x, null] : x.k === 'cplx' && x.op === 'make' ? [x.args[0], x.args[1]] : null;
    const lt = l.type,
      rt = r.type;
    if (!['+', '-', '*', '/', '==', '!='].includes(op) || !(isArith(real(lt)) && isArith(real(rt))))
      return fail(pos, `invalid operands to binary expression ('${typeStr(lt)}' and '${typeStr(rt)}')`);
    let part = commonType(real(lt), real(rt));
    if (!isFloat(part)) part = T.double;
    const ct = complexOf(part);
    const conv = (x: TExpr) => (isComplex(x.type) ? this.convert(x, ct) : this.convert(x, part));
    let a = conv(l),
      b = conv(r);
    if (op === '==' || op === '!=') {
      if (!isComplex(a.type)) a = this.convert(a, ct);
      if (!isComplex(b.type)) b = this.convert(b, ct);
      return { k: 'cplx', op: op === '==' ? 'eq' : 'ne', args: [a, b], type: T.int, pos };
    }
    const kind: 'add' | 'sub' | 'mul' | 'div' = op === '+' ? 'add' : op === '-' ? 'sub' : op === '*' ? 'mul' : 'div';
    // a real divided by a complex: the complex quotient of (x + 0i)
    if (kind === 'div' && !isComplex(a.type)) a = this.convert(a, ct);
    // operands made of parts (a constant `3.0 + 4.0i`): the result's parts, part by part, as lower.ts computes them
    const pa = parts(a),
      pb = parts(b);
    if (pa && pb && (kind === 'add' || kind === 'sub' || !pa[1] || !pb[1])) {
      const bin = (o: string, x: TExpr, y: TExpr): TExpr => ({ k: 'bin', op: o, l: x, r: y, type: part, pos });
      const o = op;
      let re: TExpr, im: TExpr;
      if (kind === 'add' || kind === 'sub') {
        re = bin(o, pa[0], pb[0]);
        im = pa[1] && pb[1] ? bin(o, pa[1], pb[1]) : pa[1] ? pa[1] : kind === 'add' ? pb[1]! : { k: 'unop', op: '-', e: pb[1]!, type: part, pos };
      } else if (!pa[1]) {
        re = bin(o, pa[0], pb[0]);
        im = bin(o, pa[0], pb[1]!);
      } else {
        re = bin(o, pa[0], pb[0]);
        im = bin(o, pa[1], pb[0]);
      }
      return { k: 'cplx', op: 'make', args: [re, im], type: ct, pos };
    }
    const both = isComplex(a.type) && isComplex(b.type);
    let helper: Sym | undefined;
    if (both && (kind === 'mul' || kind === 'div')) {
      const f = part === T.float;
      const name = `__${kind}${f ? 's' : 'd'}c3`;
      const p = f ? T.float : T.double;
      const ht = complexOf(p);
      helper = (this.lookup(name) as Sym | null) ?? this.declareFunc(name, fnType(ht, [p, p, p, p]), pos, false, []);
    }
    return { k: 'cplx', op: kind, args: [a, b], type: ct, pos, ...(helper ? { helper } : {}) };
  },

  binary(this: Sema, op: string, le: Expr, re: Expr, pos: Pos): TExpr {
    if (op === '&&' || op === '||') {
      const l = this.cond(le),
        r = this.cond(re);
      return { k: 'logic', op, l, r, type: T.int, pos };
    }
    let l = this.value(le),
      r = this.value(re);
    const lt = l.type,
      rt = r.type;
    if (isComplex(lt) || isComplex(rt)) return this.complexBinary(op, l, r, pos);
    switch (op) {
      case '+':
        if (lt.k === 'ptr' && isInteger(rt)) return this.ptrAdd(l, r, false, pos);
        if (rt.k === 'ptr' && isInteger(lt)) return this.ptrAdd(r, l, false, pos);
        break;
      case '-':
        if (lt.k === 'ptr' && isInteger(rt)) return this.ptrAdd(l, r, true, pos);
        if (lt.k === 'ptr' && rt.k === 'ptr') {
          if (runtimeSized(lt.to)) return { k: 'ptrdiff', l, r, size: 0, vsize: this.sizeExpr(lt.to, pos), type: PTRDIFF_T, pos };
          const size = lt.to.k === 'void' ? 1 : sizeOf(lt.to, pos);
          return { k: 'ptrdiff', l, r, size, type: PTRDIFF_T, pos };
        }
        break;
      case '<<':
      case '>>': {
        if (!isInteger(lt) || !isInteger(rt)) fail(pos, `invalid operands to binary expression ('${typeStr(lt)}' and '${typeStr(rt)}')`);
        const t = promote(lt);
        return { k: 'bin', op, l: this.convert(l, t), r: this.convert(r, promote(rt)), type: t, pos };
      }
      case '==':
      case '!=':
      case '<':
      case '>':
      case '<=':
      case '>=':
        if (lt.k === 'ptr' || rt.k === 'ptr') {
          let pt: CType;
          if (lt.k === 'ptr' && rt.k === 'ptr') pt = lt;
          else if (lt.k === 'ptr') {
            if (!isInteger(rt)) fail(pos, `invalid operands to binary expression`);
            pt = lt;
          } else {
            if (!isInteger(lt)) fail(pos, `invalid operands to binary expression`);
            pt = rt;
          }
          return { k: 'bin', op, l: this.convert(l, pt), r: this.convert(r, pt), type: T.int, pos };
        }
        if (!isArith(lt) || !isArith(rt)) fail(pos, `invalid operands to binary expression ('${typeStr(lt)}' and '${typeStr(rt)}')`);
        {
          const ct = commonType(lt, rt);
          return { k: 'bin', op, l: this.convert(l, ct), r: this.convert(r, ct), type: T.int, pos };
        }
    }
    const intOnly = op === '%' || op === '&' || op === '|' || op === '^';
    if (!isArith(lt) || !isArith(rt) || (intOnly && (!isInteger(lt) || !isInteger(rt))))
      fail(pos, `invalid operands to binary expression ('${typeStr(lt)}' and '${typeStr(rt)}')`);
    const ct = commonType(lt, rt);
    l = this.convert(l, ct);
    r = this.convert(r, ct);
    return { k: 'bin', op, l, r, type: ct, pos };
  },

  checkModifiable(this: Sema, l: TExpr, pos: Pos): void {
    if (!isLvalue(l)) fail(pos, 'expression is not assignable');
    if (l.type.k === 'array') fail(pos, `array type '${typeStr(l.type)}' is not assignable`);
    if (l.type.k === 'func') fail(pos, 'function is not assignable');
    // a const object named directly, or a member of one reached with `.`
    let base = l;
    while (base.k === 'member') base = base.e;
    if (base.k === 'var' && base.sym.readonly)
      fail(pos, `cannot assign to variable '${base.sym.name}' with const-qualified type`);
  },

  assign(this: Sema, op: string, le: Expr, re: Expr, pos: Pos): TExpr {
    const l = this.expr(le);
    this.checkModifiable(l, pos);
    const r = this.value(re);
    // a bit-field that promotes: the arithmetic of `op=` is on its promoted value, and the assignment's value has the
    // promoted type, as a read of the bit-field would; the store converts to the declared type (PR #5 review)
    const bf = this.bitFieldPromotion(l);
    const value = (e: TExpr): TExpr => (bf ? this.convert(e, bf) : e);
    if (op === '=') {
      if (l.type.k === 'struct' && !isComplex(l.type)) {
        if (r.type.k !== 'struct' || r.type.s !== l.type.s) fail(pos, `assigning to '${typeStr(l.type)}' from incompatible type '${typeStr(r.type)}'`);
        return { k: 'assign', l, r, type: unqual(l.type), pos };
      }
      // the value of an assignment has the lvalue's unqualified type (6.5.16p3)
      return value({ k: 'assign', l, r: this.assignConv(r, l.type, pos, 'assigning to'), type: unqual(l.type), pos });
    }
    const bop = op.slice(0, -1);
    const lt = unqual(l.type);
    const vt = bf ?? lt;
    if (isComplex(lt) || isComplex(r.type)) {
      // l op= r with a complex operand: l = l op r, with l evaluated twice, so only an lvalue without side effects
      if (!sideEffectFree(l)) fail(pos, `compound assignment to a complex lvalue that has side effects is not supported`);
      return { k: 'assign', l, r: this.convert(this.complexBinary(bop, this.rvalue(l), r, pos), lt), type: lt, pos };
    }
    if (lt.k === 'ptr' && (bop === '+' || bop === '-')) {
      if (!isInteger(r.type)) fail(pos, `invalid operands to binary expression ('${typeStr(lt)}' and '${typeStr(r.type)}')`);
      const size = lt.to.k === 'void' ? 1 : sizeOf(lt.to, pos);
      return { k: 'opassign', op: bop, l, r: this.convert(r, intOf(r.type).signed ? PTRDIFF_T : SIZE_T), ct: lt, size, type: lt, pos };
    }
    if (!isArith(lt) || !isArith(r.type)) fail(pos, `invalid operands to binary expression ('${typeStr(lt)}' and '${typeStr(r.type)}')`);
    if ((bop === '%' || bop === '&' || bop === '|' || bop === '^' || bop === '<<' || bop === '>>') && (!isInteger(lt) || !isInteger(r.type)))
      fail(pos, `invalid operands to binary expression ('${typeStr(lt)}' and '${typeStr(r.type)}')`);
    if (bop === '<<' || bop === '>>') {
      const ct = promote(vt);
      return value({ k: 'opassign', op: bop, l, r: this.convert(r, promote(r.type)), ct, size: 0, type: lt, pos });
    }
    const ct = commonType(vt, r.type);
    return value({ k: 'opassign', op: bop, l, r: this.convert(r, ct), ct, size: 0, type: lt, pos });
  },

  incdec(this: Sema, l: TExpr, post: boolean, dir: number, pos: Pos): TExpr {
    this.checkModifiable(l, pos);
    const t = unqual(l.type);
    if (!isScalar(t)) fail(pos, `cannot increment value of type '${typeStr(t)}'`);
    let delta = dir;
    if (t.k === 'ptr') delta = dir * (t.to.k === 'void' ? 1 : sizeOf(t.to, pos));
    const e: TExpr = { k: 'incdec', l, post, delta, type: t, pos };
    // ++x is x += 1, so its value promotes as an assignment's does; x++'s value keeps the declared type, as clang
    // (GCC promotes it too: the standard leaves a bit-field's type to the implementation)
    const bf = post ? null : this.bitFieldPromotion(l);
    return bf ? this.convert(e, bf) : e;
  },

  unary(this: Sema, op: string, ee: Expr, pos: Pos): TExpr {
    switch (op) {
      case '++':
      case '--':
        return this.incdec(this.expr(ee), false, op === '++' ? 1 : -1, pos);
      case '&': {
        const x = this.expr(ee);
        if (x.k === 'member' && x.field.bits) fail(pos, 'address of bit-field requested');
        if (x.type.k === 'func') {
          if (x.k === 'var') x.sym.tableRef = true;
          return { k: 'decay', e: x, type: ptr(x.type), pos };
        }
        // &*p is p, &a[i] is a + i
        if (x.k === 'deref') return { ...x.e, type: ptr(x.type) } as TExpr;
        if (!isLvalue(x)) fail(pos, 'cannot take the address of an rvalue');
        this.markAddr(x);
        return { k: 'addr', e: x, type: ptr(x.type), pos };
      }
      case '*': {
        const p = this.value(ee);
        if (p.type.k !== 'ptr') return fail(pos, `indirection requires pointer operand ('${typeStr(p.type)}' invalid)`);
        if (p.type.to.k === 'func') return p; // *f is f
        return { k: 'deref', e: p, type: p.type.to, pos };
      }
      case '+':
      case '-':
      case '~': {
        const v = this.value(ee);
        // a complex operand: +z, -z, and GNU's ~z, the conjugate
        if (isComplex(v.type)) return op === '+' ? v : { k: 'cplx', op: op === '-' ? 'neg' : 'conj', args: [v], type: v.type, pos };
        if (!isArith(v.type) || (op === '~' && !isInteger(v.type))) fail(pos, `invalid argument type '${typeStr(v.type)}' to unary expression`);
        const t = promote(v.type);
        const c = this.convert(v, t);
        if (op === '+') return c.type === v.type && c === v ? { k: 'cast', e: v, type: t, pos } : c;
        return { k: 'unop', op, e: c, type: t, pos };
      }
      case '!': {
        const v = this.cond(ee);
        return { k: 'not', e: v, type: T.int, pos };
      }
    }
    return fail(pos, `unknown unary operator ${op}`);
  },

  conditional(this: Sema, e: Expr & { k: 'cond' }, pos: Pos): TExpr {
    const c = this.cond(e.c);
    const omitted = e.a === e.c; // GNU `c ?: b`: the parser repeats c as the middle operand
    let a = omitted ? c : this.value(e.a);
    let b = this.value(e.b);
    const at = a.type,
      bt = b.type;
    let t: CType;
    const real = (x: CType): CType => (isComplex(x) ? complexPart(x) : x);
    if (isArith(at) && isArith(bt)) {
      t = commonType(at, bt);
    } else if ((isComplex(at) || isComplex(bt)) && isArith(real(at)) && isArith(real(bt))) {
      // the usual arithmetic conversions with a complex operand (musl's <tgmath.h> picks a function with such ?: chains)
      t = complexOf(commonType(real(at), real(bt)));
    } else if (at.k === 'struct' && bt.k === 'struct' && at.s === bt.s) t = at;
    else if (at.k === 'void' || bt.k === 'void') t = T.void;
    else if (at.k === 'ptr' && bt.k === 'ptr')
      // 6.5.15p6: a null pointer constant takes the other operand's type (musl's <tgmath.h> selects types with
      // `0 ? (T *)0 : (void *)!(c)`); else a pointer to void wins
      t = this.isNullConst(b) ? at : this.isNullConst(a) ? bt : at.to.k === 'void' ? at : bt.to.k === 'void' ? bt : at;
    else if (at.k === 'ptr' && isInteger(bt)) t = at;
    else if (bt.k === 'ptr' && isInteger(at)) t = bt;
    else return fail(pos, `incompatible operand types ('${typeStr(at)}' and '${typeStr(bt)}')`);
    a = this.convert(a, t);
    b = this.convert(b, t);
    return { k: 'cond', c, a, b, type: t, pos, omitted };
  },

  call(this: Sema, e: Expr & { k: 'call' }, pos: Pos): TExpr {
    // builtins first: they are not declared
    if (e.f.k === 'ident' && !this.lookup(e.f.name)) {
      const b = this.builtin(e.f.name, e.args, pos);
      if (b) return b;
      if (e.f.name.startsWith('__builtin_')) fail(e.f.pos ?? pos, `use of unknown builtin '${e.f.name}'`);
      // an undeclared alloca is GCC's builtin (glibc declares it in stdlib.h; ctk-c's headers keep to C11)
      if (e.f.name === 'alloca') return this.builtin('__builtin_alloca', e.args, pos)!;
      // C89 implicit declaration: int name()
      this.warn(pos, `call to undeclared function '${e.f.name}'; ISO C99 and later do not support implicit function declarations`);
      this.declareFunc(e.f.name, { k: 'func', ret: T.int, params: [], variadic: false, proto: false }, pos, false, []);
    }
    let f = this.expr(e.f);
    let sym: Sym | null = f.k === 'var' && f.sym.kind === 'func' ? f.sym : null;
    if (f.type.k === 'func') {
      f = { k: 'decay', e: f, type: ptr(f.type), pos: f.pos };
    } else f = this.rvalue(f);
    if (f.type.k !== 'ptr' || f.type.to.k !== 'func') return fail(pos, `called object type '${typeStr(f.type)}' is not a function or function pointer`);
    if (f.k !== 'decay') sym = null;
    const ft = f.type.to as CType & { k: 'func' };
    const args: TExpr[] = [];
    // a call of a function defined old-style is not checked against its parameters (C11 6.5.2.2p6): the arguments
    // are promoted, then made the promoted parameter's type when both are scalars (codegen pads missing arguments
    // with zeros and evaluates extra ones for their effects)
    const old = !!sym?.oldStyle;
    if (ft.proto && !old) {
      if (e.args.length < ft.params.length) fail(pos, `too few arguments to function call, expected ${ft.params.length}, have ${e.args.length}`);
      if (e.args.length > ft.params.length && !ft.variadic) fail(pos, `too many arguments to function call, expected ${ft.params.length}, have ${e.args.length}`);
    }
    e.args.forEach((a, i) => {
      const v = this.value(a);
      if (ft.proto && i < ft.params.length && !old) args.push(this.assignConv(v, ft.params[i], a.pos, 'passing to parameter of type'));
      else if (old && i < ft.params.length && isScalar(v.type) && isScalar(ft.params[i])) args.push(this.convert(this.defaultPromote(v), ft.params[i]));
      else args.push(this.defaultPromote(v));
    });
    if (ft.ret.k !== 'void' && !isComplete(ft.ret)) fail(pos, `calling function with incomplete return type '${typeStr(ft.ret)}'`);
    return { k: 'call', f, args, ft, sym, type: ft.ret, pos };
  },

  defaultPromote(this: Sema, v: TExpr): TExpr {
    if (v.type.k === 'float' && v.type.kind === 'float') return this.convert(v, T.double);
    if (isInteger(v.type)) return this.convert(v, promote(v.type));
    return v;
  },
};

export function isLvalue(e: TExpr): boolean {
  return e.k === 'var' || e.k === 'deref' || e.k === 'member' || e.k === 'str' || e.k === 'compound';
}

/** the type of an integer constant (6.4.4.1): the first of a list that can represent it */
function intLiteralType(e: Expr & { k: 'int' }): CType {
  const v = e.value;
  const fits = (t: CType) => {
    const it = t as CType & { k: 'int' };
    const bits = BigInt(it.size * 8);
    return it.signed ? v <= (1n << (bits - 1n)) - 1n : v <= (1n << bits) - 1n;
  };
  let cands: CType[];
  if (e.unsigned) cands = e.long === 2 ? [T.ullong] : e.long === 1 ? [T.ulong, T.ullong] : [T.uint, T.ulong, T.ullong];
  else if (e.decimal) cands = e.long === 2 ? [T.llong] : e.long === 1 ? [T.long, T.llong] : [T.int, T.long, T.llong];
  else cands = e.long === 2 ? [T.llong, T.ullong] : e.long === 1 ? [T.long, T.ulong, T.llong, T.ullong] : [T.int, T.uint, T.long, T.ulong, T.llong, T.ullong];
  for (const t of cands) if (fits(t)) return t;
  return T.ullong;
}

/** an lvalue whose evaluation has no side effects (a variable, its members, what a variable points to) */
function sideEffectFree(e: TExpr): boolean {
  if (e.k === 'var') return true;
  if (e.k === 'member') return sideEffectFree(e.e);
  if (e.k === 'rval' || e.k === 'decay') return sideEffectFree(e.e);
  if (e.k === 'deref') return sideEffectFree(e.e);
  return false;
}
