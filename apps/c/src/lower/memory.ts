// memory.ts — FuncLower's lvalues and memory (a part of the FuncLower class, attached in function.ts). An lvalue
// (`LV`) is described, not generated, until it is used: an SSA variable, or memory at a base value plus a constant
// offset (with a bit-field's position), so that `p->a.b[3]` is one load with an offset when the index is constant.
// Loads and stores carry their facts (`volatile`); a store into a bit-field is a read-modify-write; an aggregate is
// copied (`copy`).

import { fail } from '../diag.ts';
import { alignOf, intOf, isVolatile, sizeOf } from '../sema/types.ts';
import type { CType, Field } from '../sema/types.ts';
import type { TExpr } from '../sema/tast.ts';
import type { Value, FuncLower, Storage } from './function.ts';

/** an lvalue: an SSA variable, or memory at an address value plus a constant offset (a bitfield when `bits`) */
export type LV =
  | { k: 'var'; x: number; type: CType }
  | { k: 'mem'; base: Value; offset: number; type: CType; bits: Field['bits'] };

const log2 = (n: number) => (n >= 8 ? 3 : n >= 4 ? 2 : n >= 2 ? 1 : 0);
export const isPow2 = (n: number) => n > 0 && (n & (n - 1)) === 0;

export const memoryMethods = {
  lvalue(this: FuncLower, e: TExpr): LV {
    return this.at(e.pos, () => this.lvalue_(e));
  },

  lvalue_(this: FuncLower, e: TExpr): LV {
    switch (e.k) {
      case 'var': {
        const s = e.sym;
        if (s.storage === 'global' || s.kind === 'func') return { k: 'mem', base: this.staticAddr(s), offset: 0, type: e.type, bits: null };
        const st = this.storage.get(s);
        if (!st) return fail(e.pos, `internal: no storage for '${s.name}'`);
        if (st.k === 'var' && s.type.k === 'array') return { k: 'mem', base: this.readVar(st.x), offset: 0, type: e.type, bits: null };
        if (st.k === 'var') return { k: 'var', x: st.x, type: e.type };
        return { k: 'mem', base: st.base, offset: st.offset, type: e.type, bits: null };
      }
      case 'str':
        return { k: 'mem', base: this.strAddr(e.lit), offset: 0, type: e.type, bits: null };
      case 'deref': {
        const { base, offset } = this.address(e.e);
        return { k: 'mem', base, offset, type: e.type, bits: null };
      }
      case 'member': {
        const lv = this.lvalue(e.e);
        if (lv.k !== 'mem') return fail(e.pos, 'internal: member of a non-memory lvalue');
        // (the member's type is volatile when the struct is: sema qualifies it)
        return { ...lv, offset: lv.offset + e.offset, type: e.type, bits: e.field.bits };
      }
      case 'compound': {
        const s = e.sym;
        let st = this.storage.get(s);
        if (!st) this.storage.set(s, (st = { k: 'mem', ...this.slot(sizeOf(s.type), alignOf(s.type)) }));
        const m = st as Storage & { k: 'mem' };
        this.initObject(s.type, m.base, m.offset, e.init);
        return { k: 'mem', base: m.base, offset: m.offset, type: e.type, bits: null };
      }
      default:
        return fail(e.pos, `internal: not an lvalue (${e.k})`);
    }
  },

  /** an address as a base value plus a non-negative constant offset (pointer + constant folds into the offset) */
  address(this: FuncLower, p: TExpr): { base: Value; offset: number } {
    if (p.k === 'ptradd' && !p.neg && p.i.k === 'int' && !p.vsize) {
      const d = Number(p.i.value) * p.size;
      if (d >= 0 && d < 0x80000000) {
        const r = this.address(p.p);
        return { base: r.base, offset: r.offset + d };
      }
    }
    if ((p.k === 'decay' || p.k === 'addr') && !(p.e.k === 'var' && p.e.sym.kind === 'func')) {
      const lv = this.lvalue(p.e);
      if (lv.k !== 'mem' || lv.bits) return fail(p.pos, 'internal: the address of an object not in memory');
      return { base: lv.base, offset: lv.offset };
    }
    return { base: this.gen(p), offset: 0 };
  },

  load(this: FuncLower, lv: LV): Value {
    if (lv.k === 'var') return this.readVar(lv.x);
    const t = lv.type;
    if (t.k === 'struct' || t.k === 'array' || t.k === 'func') return this.addrOf(lv);
    if (lv.bits) return this.loadBits(lv);
    return this.loadNode(t, lv.base, lv.offset);
  },

  addrOf(this: FuncLower, lv: LV & { k: 'mem' }): Value {
    const base = this.toPtr(this.r(lv.base));
    if (!lv.offset) return base;
    return this.ptrAdd(base, this.i32(lv.offset));
  },

  /** a load or store's facts: volatile for a volatile object */
  access(this: FuncLower, t: CType, offset: number, align: number): Record<string, unknown> {
    return isVolatile(t) ? { offset, align, volatile: true } : { offset, align };
  },

  loadNode(this: FuncLower, t: CType, base: Value, offset: number): Value {
    const it = t.k === 'enum' ? t.e.base : t;
    let op: string;
    if (it.k === 'int') {
      if (it.size === 1) op = it.signed ? 'i32.load8_s' : 'i32.load8_u';
      else if (it.size === 2) op = it.signed ? 'i32.load16_s' : 'i32.load16_u';
      else if (it.size === 4) op = 'i32.load';
      else op = 'i64.load';
    } else if (it.k === 'float') op = it.size === 4 ? 'f32.load' : 'f64.load';
    else op = 'i32.load';
    const v = this.b[op](this.r(base), this.access(t, offset, log2(sizeOf(it))));
    // a pointer comes from memory as the i32 it is there
    return it.k === 'ptr' ? this.toPtr(v) : v;
  },

  storeNode(this: FuncLower, t: CType, base: Value, offset: number, v: Value): void {
    const it = t.k === 'enum' ? t.e.base : t;
    let op: string;
    if (it.k === 'int') op = it.size === 1 ? 'i32.store8' : it.size === 2 ? 'i32.store16' : it.size === 4 ? 'i32.store' : 'i64.store';
    else if (it.k === 'float') op = it.size === 4 ? 'f32.store' : 'f64.store';
    else op = 'i32.store';
    this.b[op](this.r(base), this.toInt(this.r(v)), this.access(t, offset, log2(sizeOf(it))));
  },

  /** the storage unit of a bitfield of type t: its load op and width in bits; `bytes` when it is not the type's size */
  unit(this: FuncLower, t: CType, bytes?: number): { ld: string; st: string; w: 32 | 64; size: number } {
    const size = bytes ?? sizeOf(t);
    if (size === 8) return { ld: 'i64.load', st: 'i64.store', w: 64, size };
    return { ld: size === 1 ? 'i32.load8_u' : size === 2 ? 'i32.load16_u' : 'i32.load', st: size === 1 ? 'i32.store8' : size === 2 ? 'i32.store16' : 'i32.store', w: 32, size };
  },

  loadBits(this: FuncLower, lv: LV & { k: 'mem' }): Value {
    const { width, shift, size } = lv.bits!;
    const u = this.unit(lv.type, size);
    const signed = intOf(lv.type).signed;
    const raw = this.b[u.ld](this.r(lv.base), this.access(lv.type, lv.offset, log2(u.size)));
    if (u.w === 64) {
      const k = (n: number) => this.i64(BigInt(n));
      const x = signed
        ? this.op('i64.shr_s', this.op('i64.shl', raw, k(64 - shift - width)), k(64 - width))
        : this.op('i64.and', this.op('i64.shr_u', raw, k(shift)), this.i64((1n << BigInt(width)) - 1n));
      return sizeOf(lv.type) === 8 ? x : this.op('i32.wrap_i64', x); // a packed field of a narrower type in a wider unit
    }
    if (signed) return this.op('i32.shr_s', this.op('i32.shl', raw, this.i32(32 - shift - width)), this.i32(32 - width));
    const sh = shift ? this.op('i32.shr_u', raw, this.i32(shift)) : raw;
    return width === 32 ? sh : this.op('i32.and', sh, this.i32((1 << width) - 1));
  },

  /**
   * store v into a bitfield (read-modify-write). The storage unit is read after v is evaluated: v may change another
   * field of the same unit (`s.a = f()` where f sets s.b), and C sequences the store after the right operand, so a unit
   * read before v would write the other field's old value back.
   */
  storeBits(this: FuncLower, lv: LV & { k: 'mem' }, v0: Value): void {
    let v = this.r(v0);
    const { width, shift, size } = lv.bits!;
    const u = this.unit(lv.type, size);
    const old = this.b[u.ld](this.r(lv.base), this.access(lv.type, lv.offset, log2(u.size)));
    let nv: Value;
    if (u.w === 64) {
      if (sizeOf(lv.type) !== 8) v = this.op('i64.extend_i32_u', v); // a packed field of a narrower type in a wider unit
      const mask = (1n << BigInt(width)) - 1n;
      nv = this.op('i64.or', this.op('i64.and', old, this.i64(~(mask << BigInt(shift)))), this.op('i64.shl', this.op('i64.and', v, this.i64(mask)), this.i64(BigInt(shift))));
    } else {
      const mask = width === 32 ? -1 : (1 << width) - 1;
      const field = this.op('i32.and', v, this.i32(mask));
      nv = this.op('i32.or', this.op('i32.and', old, this.i32(~(mask << shift))), shift ? this.op('i32.shl', field, this.i32(shift)) : field);
    }
    this.b[u.st](this.r(lv.base), nv, this.access(lv.type, lv.offset, log2(u.size)));
  },

  /** the value a bitfield holds after storing v into it (truncated and, if signed, sign-extended) */
  bitsValue(this: FuncLower, lv: LV & { k: 'mem' }, v: Value): Value {
    const { width } = lv.bits!;
    const signed = intOf(lv.type).signed;
    if (sizeOf(lv.type) === 8) {
      const k = (n: number) => this.i64(BigInt(n));
      return signed ? this.op('i64.shr_s', this.op('i64.shl', v, k(64 - width)), k(64 - width)) : this.op('i64.and', v, this.i64((1n << BigInt(width)) - 1n));
    }
    if (width === 32) return v;
    return signed ? this.op('i32.shr_s', this.op('i32.shl', v, this.i32(32 - width)), this.i32(32 - width)) : this.op('i32.and', v, this.i32((1 << width) - 1));
  },

  /** store v (a value of lv's type) into lv */
  store(this: FuncLower, lv: LV, v: Value): void {
    if (lv.k === 'var') return this.writeVar(lv.x, this.r(v));
    if (lv.bits) return this.storeBits(lv, v);
    if (lv.type.k === 'struct' || lv.type.k === 'array') return this.copy(this.addrOf(lv), v, sizeOf(lv.type));
    this.storeNode(lv.type, lv.base, lv.offset, v);
  },

  copy(this: FuncLower, dst: Value, src: Value, size: number): void {
    this.b['memory.copy'](this.r(dst), this.r(src), this.i32(size));
  },
};
