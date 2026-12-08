// init.ts — Sema's initializers (a part of the `Sema` class, attached in sema.ts): an initializer, braced or not, with
// designators and elided braces, flattened into (offset, type, expression) items; string literals (interned per unit,
// and as array initializers); compound literals; the check that a static object's initializer is constant. The items
// are what the lowering writes into the static data (lower/program.ts) or stores into a local (lower/stmt.ts).

import { fail } from '../diag.ts';
import type { Pos } from '../diag.ts';
import type { Designator, Expr, Init } from '../front/ast.ts';
import { arrayOf, complexPart, isComplex, isFloat, isInteger, isScalar, sizeOf, typeStr } from './types.ts';
import type { CType, StructInfo } from './types.ts';
import type { InitItem, StrLit, TExpr } from './tast.ts';
import { newSym, symIds } from './tast.ts';
import { constValue } from './const.ts';
import type { Sema } from './sema.ts';

export const initMethods = {
  /**
   * Flatten an initializer for an object of type t at byte offset `off` into `out`. Returns the type, completed if it
   * was an array of unknown size.
   */
  initializer(this: Sema, t: CType, init: Init, off: number, out: InitItem[]): CType {
    if (init.k === 'expr') {
      const str = stringOf(init.e);
      if (t.k === 'array' && str && isCharArrayFor(t, str)) return this.stringInit(t, str, off, out);
      if (t.k === 'array') fail(init.pos, `array initializer must be an initializer list${isIntegerArray(t) ? ' or string literal' : ''}`);
      const e = this.value(init.e);
      if (isComplex(t)) {
        // a complex value made of two parts (a constant, at file scope) initializes them one by one
        const v = this.assignConv(e, t, init.pos, 'initializing');
        if (v.k === 'cplx' && v.op === 'make') {
          const pt = complexPart(t);
          out.push({ offset: off, type: pt, e: v.args[0], bits: null }, { offset: off + sizeOf(pt), type: pt, e: v.args[1], bits: null });
        } else out.push({ offset: off, type: t, e: v, bits: null });
        return t;
      }
      if (t.k === 'struct') {
        if (e.type.k !== 'struct' || e.type.s !== t.s) fail(init.pos, `initializing '${typeStr(t)}' with an expression of incompatible type '${typeStr(e.type)}'`);
        out.push({ offset: off, type: t, e, bits: null });
        return t;
      }
      out.push({ offset: off, type: t, e: this.assignConv(e, t, init.pos, 'initializing'), bits: null });
      return t;
    }
    // a character array's string literal, in braces (6.7.9p14: "optionally enclosed in braces"; musl's
    // `static const char xdigits[17] = { "0123456789ABCDEF" };`)
    if (t.k === 'array' && init.items.length === 1 && !init.items[0].desig.length && init.items[0].init.k === 'expr') {
      const str = stringOf(init.items[0].init.e);
      if (str && isCharArrayFor(t, str)) return this.stringInit(t, str, off, out);
    }
    // a complex object from one value in braces (a scalar's braces); two values are its parts (clang's CMPLX), no more
    if (isComplex(t)) {
      const d = init.items.find(x => x.desig.length);
      if (d) fail(d.desig[0].pos, `designator into non-aggregate type '${typeStr(t)}'`);
      if (init.items.length > 2) fail(init.items[2].init.pos, `excess elements in initializer of type '${typeStr(t)}'`);
      if (init.items.length === 1) return this.initializer(t, init.items[0].init, off, out);
    }
    if (isScalar(t)) {
      if (!init.items.length) {
        out.push({ offset: off, type: t, e: this.zero(t, init.pos), bits: null });
        return t;
      }
      const first = init.items[0];
      if (first.desig.length) fail(init.pos, 'designator in initializer for scalar type');
      return this.initializer(t, first.init, off, out);
    }
    if (t.k !== 'array' && t.k !== 'struct') return fail(init.pos, `cannot initialize an object of type '${typeStr(t)}'`);
    const r = this.fillAggregate(t, off, init.items, 0, true, null, out);
    return r.type;
  },

  stringInit(this: Sema, t: CType & { k: 'array' }, str: Expr & { k: 'str' }, off: number, out: InitItem[]): CType {
    const lit = this.strLitOf(str);
    let n = t.n;
    if (n === null) n = lit.units.length;
    const type = arrayOf(t.of, n);
    out.push({ offset: off, type, e: { k: 'str', lit, type: arrayOf(t.of, lit.units.length), pos: str.pos }, bits: null });
    return type;
  },

  /**
   * Fill the aggregate t (at `off`) from items[i…]. `braced`: the items are t's own brace list (consume them all);
   * otherwise t's braces were elided and filling stops at t's end or at a designator. `desig`: designators to apply
   * to the first item (the rest of a nested designation). Returns the next item index and t's (completed) type.
   */
  fillAggregate(
    this: Sema,
    t: CType,
    off: number,
    items: { desig: Designator[]; init: Init }[],
    i: number,
    braced: boolean,
    desig: Designator[] | null,
    out: InitItem[],
  ): { i: number; type: CType } {
    if (t.k === 'array') {
      const esz = sizeOf(t.of);
      let idx = 0,
        max = 0;
      while (i < items.length) {
        const item = items[i];
        let ds = desig ?? item.desig;
        desig = null;
        if (ds.length) {
          if (!braced && ds === item.desig) break;
          const d = ds[0];
          if (d.k !== 'index') fail(d.pos, `field designator '${d.name}' does not refer to any field in type '${typeStr(t)}'`);
          idx = Number(this.intConst(d.index));
          const last = d.last ? Number(this.intConst(d.last)) : idx;
          if (idx < 0 || (t.n !== null && last >= t.n)) fail(d.pos, `array index ${last} is past the end of the array`);
          ds = ds.slice(1);
          // a GNU range [a ... b] = v: the same initializer for each element
          for (let k = idx; k < last; k++) this.fillOne(t.of, off + k * esz, [{ desig: ds, init: item.init }], 0, ds, out);
          idx = last;
          i = this.fillOne(t.of, off + idx * esz, items, i, ds, out);
        } else {
          if (t.n !== null && idx >= t.n) {
            if (braced) {
              this.warn(posOfInit(item.init), 'excess elements in array initializer');
              i = items.length;
            }
            break;
          }
          i = this.fillOne(t.of, off + idx * esz, items, i, null, out);
        }
        idx++;
        max = Math.max(max, idx);
      }
      const type = t.n === null ? arrayOf(t.of, max) : t;
      return { i, type };
    }
    if (t.k !== 'struct') return fail(null, 'internal: fillAggregate on a scalar');
    const s = t.s as StructInfo;
    if (!s.complete) fail(items[i] ? posOfInit(items[i].init) : null, `initialization of incomplete type '${typeStr(t)}'`);
    const fields = s.fields.filter(f => f.name !== null || !f.bits);
    let fi = 0;
    let first = true;
    while (i < items.length) {
      const item = items[i];
      let ds = desig ?? item.desig;
      desig = null;
      if (ds.length) {
        if (!braced && ds === item.desig) break;
        const d = ds[0];
        if (d.k !== 'field') fail(d.pos, `array designator cannot initialize non-array type '${typeStr(t)}'`);
        // a designated member, possibly inside an anonymous member: the path to it
        const path = fieldPath(s, d.name);
        if (!path) return fail(d.pos, `field designator '${d.name}' does not refer to any field in type '${typeStr(t)}'`);
        const top = path[0];
        fi = fields.indexOf(top);
        let rest = ds.slice(1);
        if (path.length > 1) rest = [...path.slice(1).map(f => ({ k: 'field' as const, name: f.name!, pos: d.pos })), ...rest];
        i = this.fillMember(top, off, items, i, rest, out);
        fi++;
      } else {
        if (fi >= fields.length || (s.union && !first)) {
          if (braced) {
            this.warn(posOfInit(item.init), `excess elements in ${s.union ? 'union' : 'struct'} initializer`);
            i = items.length;
          }
          break;
        }
        i = this.fillMember(fields[fi], off, items, i, null, out);
        fi++;
      }
      first = false;
      if (s.union && !braced) break;
    }
    return { i, type: t };
  },

  fillMember(this: Sema, f: StructInfo['fields'][0], off: number, items: { desig: Designator[]; init: Init }[], i: number, desig: Designator[] | null, out: InitItem[]): number {
    if (f.bits) {
      const item = items[i];
      if (desig?.length) fail(posOfInit(item.init), 'designator into a bit-field');
      if (item.init.k === 'list') {
        const tmp: InitItem[] = [];
        this.initializer(f.type, item.init, 0, tmp);
        out.push({ offset: off + f.offset, type: f.type, e: tmp[0].e, bits: f.bits });
      } else out.push({ offset: off + f.offset, type: f.type, e: this.assignConv(this.value(item.init.e), f.type, item.init.pos, 'initializing'), bits: f.bits });
      return i + 1;
    }
    return this.fillOne(f.type, off + f.offset, items, i, desig, out);
  },

  /**
   * initialize one subobject of type t from items[i] (with brace elision); returns the next item index. desig: the
   * rest of items[i]'s designation, [] when its designation has been used up (it chose this subobject), null when the
   * item is not designated
   */
  fillOne(this: Sema, t: CType, off: number, items: { desig: Designator[]; init: Init }[], i: number, desig: Designator[] | null, out: InitItem[]): number {
    const item = items[i];
    if (desig?.length) {
      if (t.k !== 'array' && (t.k !== 'struct' || isComplex(t))) fail(desig[0].pos, `designator into non-aggregate type '${typeStr(t)}'`);
      return this.fillAggregate(t, off, items, i, false, desig, out).i;
    }
    // a complex object is a scalar here (no brace elision into its parts)
    if (isComplex(t) && item.init.k !== 'list') {
      this.initializer(t, item.init, off, out);
      return i + 1;
    }
    if (item.init.k === 'list') {
      const ct = this.initializer(t, item.init, off, out);
      if (t.k === 'array' && t.n === null && ct !== t && !this.staticInit) fail(item.init.pos, 'initialization of flexible array member is not supported');
      return i + 1;
    }
    if (t.k === 'array' || t.k === 'struct') {
      const e0 = item.init.e;
      const str = stringOf(e0);
      if (t.k === 'array' && str && isCharArrayFor(t, str)) {
        this.stringInit(t, str, off, out);
        return i + 1;
      }
      if (t.k === 'struct') {
        const e = this.value(e0);
        if (e.type.k === 'struct' && e.type.s === t.s) {
          out.push({ offset: off, type: t, e, bits: null });
          return i + 1;
        }
        // not the struct itself: brace elision into its first member (the value is evaluated again there)
      }
      if (t.k === 'array' && t.n === null && !this.staticInit) fail(item.init.pos, 'initialization of flexible array member is not supported');
      // (a used-up designation, [], keeps the elided aggregate from reading items[i]'s designators as its own)
      return this.fillAggregate(t, off, items, i, false, desig, out).i;
    }
    out.push({ offset: off, type: t, e: this.assignConv(this.value(item.init.e), t, item.init.pos, 'initializing'), bits: null });
    return i + 1;
  },

  /** a static object's initializer must be constant */
  checkStaticInit(this: Sema, it: InitItem): void {
    if (it.e.k === 'str' && it.type.k === 'array') return;
    if (it.type.k === 'struct') {
      fail(it.e.pos, 'initializer element is not a compile-time constant');
    }
    const c = constValue(it.e);
    if (!c) fail(it.e.pos, 'initializer element is not a compile-time constant');
    if (c!.k === 'addr' && it.type.k !== 'ptr' && !(isInteger(it.type) && sizeOf(it.type) === 4))
      fail(it.e.pos, 'initializer element is not a compile-time constant');
  },

  zero(this: Sema, t: CType, pos: Pos): TExpr {
    if (isFloat(t)) return { k: 'float', value: 0, type: t, pos };
    return { k: 'int', value: 0n, type: t, pos };
  },

  strLit(this: Sema, units: number[], size: 1 | 2 | 4): StrLit {
    const key = `${size}:${units.join(',')}`;
    let s = this.strings.get(key);
    if (!s) {
      s = { units, size, id: this.unit.strings.length };
      this.strings.set(key, s);
      this.unit.strings.push(s);
    }
    return s;
  },

  strLitOf(this: Sema, e: Expr & { k: 'str' }): StrLit {
    return this.strLit(e.units, e.prefix === '' ? 1 : e.prefix === 'u' ? 2 : 4);
  },

  compoundLiteral(this: Sema, e: Expr & { k: 'compound' }, pos: Pos): TExpr {
    let t = this.typeName(e.type);
    if (t.k === 'func') fail(pos, 'compound literal has function type');
    const items: InitItem[] = [];
    t = this.initializer(t, e.init, 0, items);
    if (!this.fn) {
      const s = newSym(`__compound${symIds}`, 'var', t, pos, 'global', 'none');
      s.defined = true;
      const flat = flattenStatic(items);
      for (const it of flat) this.checkStaticInit(it);
      s.init = flat;
      this.unit.globals.push(s);
      return { k: 'var', sym: s, type: t, pos };
    }
    const s = newSym(`__compound${symIds}`, 'var', t, pos, 'local', 'none');
    s.addrTaken = true;
    this.fn.locals.push(s);
    return { k: 'compound', sym: s, init: items, type: t, pos };
  },
};

/**
 * a static initializer with the compound literals that initialize aggregates inlined: `{ (struct s){1, 2} }` at file
 * scope is the items of the compound literal at the member's offset (GNU and clang accept it; it is a constant)
 */
export function flattenStatic(items: InitItem[]): InitItem[] {
  const out: InitItem[] = [];
  for (const it of items) {
    let e = it.e;
    while (e.k === 'rval' || (e.k === 'cast' && (e.type.k === 'struct' || e.type.k === 'array'))) e = e.e;
    const inner =
      it.type.k === 'struct' || it.type.k === 'array'
        ? e.k === 'compound'
          ? e.init
          : e.k === 'var' && e.sym.name.startsWith('__compound') && e.sym.init
            ? e.sym.init
            : null
        : null;
    if (inner) for (const x of flattenStatic(inner)) out.push({ ...x, offset: x.offset + it.offset });
    else out.push(it);
  }
  return out;
}

function stringOf(e: Expr): (Expr & { k: 'str' }) | null {
  return e.k === 'str' ? e : null;
}

function isIntegerArray(t: CType & { k: 'array' }): boolean {
  return isInteger(t.of);
}

/** a string literal can initialize this array: char arrays from plain strings, wide arrays from wide ones */
function isCharArrayFor(t: CType & { k: 'array' }, s: Expr & { k: 'str' }): boolean {
  if (!isInteger(t.of)) return false;
  const sz = sizeOf(t.of);
  if (s.prefix === '') return sz === 1;
  return sz === (s.prefix === 'u' ? 2 : 4);
}

function posOfInit(i: Init): Pos {
  return i.pos;
}

/** the path of members to a named member, through anonymous struct and union members */
function fieldPath(s: StructInfo, name: string): StructInfo['fields'] | null {
  for (const f of s.fields) {
    if (f.name === name) return [f];
    if (f.name === null && f.type.k === 'struct' && !f.bits) {
      const r = fieldPath(f.type.s, name);
      if (r) return [f, ...r];
    }
  }
  return null;
}
