// types.ts — C's semantic types on wasm32 (ILP32): sizes, alignments, the wasm value type of each scalar, integer
// ranks and conversions (C11 6.3.1), compatibility, and struct and union layout with bitfields (the SysV/Itanium rules
// clang uses for wasm32). Basic types are singletons, compared by identity; a struct type is identified by its
// StructInfo.
//
// Qualifiers (CTK-015 phase 3): `volatile` and `restrict` are kept on types, for the facts the lowering gives mid (a
// volatile access, a restrict parameter); `const` is not (sema keeps it on symbols, `readonly`). A qualified type is a
// copy of its unqualified type with the flags set, made once per type and set of qualifiers (`qualify`), so that the
// singletons stay singletons and `unqual(t)` gives them back. An array's qualifiers are its element's. Compatibility
// ignores qualifiers, as it did when the types had none; the value of an lvalue (sema's `rval`) and every conversion
// are unqualified.

import { fail } from '../diag.ts';
import type { Pos } from '../diag.ts';
import type { TExpr } from './tast.ts';

export type IntKind = 'bool' | 'char' | 'schar' | 'uchar' | 'short' | 'ushort' | 'int' | 'uint' | 'long' | 'ulong' | 'llong' | 'ullong';
export type FloatKind = 'float' | 'double' | 'ldouble';

export interface Field {
  name: string | null;
  type: CType;
  offset: number;
  /**
   * a bitfield: its width, and its first bit within the storage unit at `offset`, whose size is the type's, or `size`
   * bytes where a packed field spans more bytes than its type has
   */
  bits: { width: number; shift: number; size?: number } | null;
  pos: Pos;
}

export interface StructInfo {
  tag: string | null;
  union: boolean;
  complete: boolean;
  fields: Field[];
  size: number;
  align: number;
  /** a flexible array member ends the struct */
  flexible: boolean;
  id: number;
  /**
   * a complex type (C11 6.2.5p11): `float _Complex`, `double _Complex`, `long double _Complex` are laid out, passed and
   * returned as a struct of two of these (the real part, then the imaginary part); sema gives them complex arithmetic
   */
  complex?: CType;
}

export interface EnumInfo {
  tag: string | null;
  complete: boolean;
  /** the compatible integer type: unsigned int when no value is negative (as GCC and clang), else int */
  base: CType;
  id: number;
}

export type CType = (
  | { k: 'void' }
  | { k: 'int'; kind: IntKind; size: number; signed: boolean; rank: number }
  | { k: 'float'; kind: FloatKind; size: number }
  | { k: 'ptr'; to: CType }
  /** `vla`: a variable length array's element count, evaluated where it was declared (sema: a hidden local) */
  | { k: 'array'; of: CType; n: number | null; vla?: TExpr }
  | { k: 'func'; ret: CType; params: CType[]; variadic: boolean; proto: boolean }
  | { k: 'struct'; s: StructInfo }
  | { k: 'enum'; e: EnumInfo }
) & { volatile?: true; restrict?: true };

/** the qualifiers types keep */
export interface TypeQuals {
  volatile?: boolean;
  restrict?: boolean;
}
const UNQUAL = new WeakMap<CType, CType>();
const QUALIFIED = new WeakMap<CType, (CType | undefined)[]>();
/** a type without its qualifiers */
export const unqual = (t: CType): CType => UNQUAL.get(t) ?? t;
/** a type with qualifiers added (an array: its element); the same object for the same type and qualifiers */
export function qualify(t: CType, q: TypeQuals): CType {
  if (t.k === 'array') return q.volatile || q.restrict ? { ...t, of: qualify(t.of, q) } : t;
  const v = !!(q.volatile || t.volatile),
    r = !!(q.restrict || t.restrict);
  if (v === !!t.volatile && r === !!t.restrict) return t;
  const base = unqual(t);
  let vs = QUALIFIED.get(base);
  if (!vs) QUALIFIED.set(base, (vs = []));
  const i = (v ? 1 : 0) + (r ? 2 : 0);
  let c = vs[i];
  if (!c) {
    c = { ...base } as CType;
    if (v) c.volatile = true;
    if (r) c.restrict = true;
    UNQUAL.set(c, base);
    vs[i] = c;
  }
  return c;
}
/** whether an object of this type is volatile (an array: its elements; a struct: itself, its members follow) */
export const isVolatile = (t: CType): boolean => (t.k === 'array' ? isVolatile(t.of) : !!t.volatile);

const int = (kind: IntKind, size: number, signed: boolean, rank: number): CType => ({ k: 'int', kind, size, signed, rank });
export const T = {
  void: { k: 'void' } as CType,
  bool: int('bool', 1, false, 0),
  char: int('char', 1, true, 1),
  schar: int('schar', 1, true, 1),
  uchar: int('uchar', 1, false, 1),
  short: int('short', 2, true, 2),
  ushort: int('ushort', 2, false, 2),
  int: int('int', 4, true, 3),
  uint: int('uint', 4, false, 3),
  long: int('long', 4, true, 4),
  ulong: int('ulong', 4, false, 4),
  llong: int('llong', 8, true, 5),
  ullong: int('ullong', 8, false, 5),
  float: { k: 'float', kind: 'float', size: 4 } as CType,
  double: { k: 'float', kind: 'double', size: 8 } as CType,
  ldouble: { k: 'float', kind: 'ldouble', size: 8 } as CType,
};
/** size_t, ptrdiff_t, wchar_t on wasm32 */
export const SIZE_T = T.ulong;
export const PTRDIFF_T = T.long;
export const WCHAR_T = T.int;

// float constants computed at translation time are JS numbers. A JS NaN keeps the bits of whatever made it (`0/0` on
// an x86 host is the hardware's default NaN, negative), so the sign of a NaN is set explicitly where C gives it one
const BITS = new DataView(new ArrayBuffer(8));
/** whether a number's sign bit is set (a NaN's too) */
export function signBit(v: number): boolean {
  BITS.setFloat64(0, v);
  return BITS.getUint8(0) >= 0x80;
}
/** the quiet NaN of the given sign */
export function quietNaN(negative: boolean): number {
  BITS.setBigUint64(0, negative ? 0xfff8000000000000n : 0x7ff8000000000000n);
  return BITS.getFloat64(0);
}
/** a float rounded to f32, a NaN's sign kept */
export const toF32 = (v: number): number => (Number.isNaN(v) ? quietNaN(signBit(v)) : Math.fround(v));

export const ptr = (to: CType): CType => ({ k: 'ptr', to });
export const VOIDP = ptr(T.void);
/** a function type with a prototype */
export const fnType = (ret: CType, params: CType[], variadic = false): CType & { k: 'func' } => ({ k: 'func', ret, params, variadic, proto: true });
export const arrayOf = (of: CType, n: number | null): CType => ({ k: 'array', of, n });
/** a variable length array of `len` (a size_t expression) elements */
export const vlaOf = (of: CType, len: TExpr): CType => ({ k: 'array', of, n: null, vla: len });
/** a type whose size is known only at run time: a variable length array, or an array of them */
export const runtimeSized = (t: CType): boolean => t.k === 'array' && (!!t.vla || runtimeSized(t.of));

export const isInt = (t: CType): t is CType & { k: 'int' } => t.k === 'int';
export const isEnum = (t: CType): t is CType & { k: 'enum' } => t.k === 'enum';
/** an integer type, enums included */
export const isInteger = (t: CType): boolean => t.k === 'int' || t.k === 'enum';
export const isFloat = (t: CType): t is CType & { k: 'float' } => t.k === 'float';
export const isArith = (t: CType): boolean => isInteger(t) || isFloat(t);
/** a complex type (a struct of two floats with `s.complex`, complexOf) */
export const isComplex = (t: CType): boolean => t.k === 'struct' && !!t.s.complex;
/** the real type of a complex type's parts */
export const complexPart = (t: CType): CType & { k: 'float' } => (t as CType & { k: 'struct' }).s.complex as CType & { k: 'float' };
const COMPLEX = new Map<FloatKind, CType>();
/** `T _Complex` for a floating type T: one type object per T, so that two complex types of one T are the same type */
export function complexOf(part: CType): CType {
  const f = part as CType & { k: 'float' };
  let c = COMPLEX.get(f.kind);
  if (!c) {
    const s = newStruct(null, false);
    const pos = { file: '<built-in>', line: 0, col: 0 };
    layout(s, [{ name: '__re', type: part, width: null, align: 0, pos }, { name: '__im', type: part, width: null, align: 0, pos }], { packed: false, align: 0 });
    s.complex = part;
    COMPLEX.set(f.kind, (c = { k: 'struct', s }));
  }
  return c;
}
export const isPtr = (t: CType): t is CType & { k: 'ptr' } => t.k === 'ptr';
export const isScalar = (t: CType): boolean => isArith(t) || isPtr(t);
export const isAggregate = (t: CType): boolean => t.k === 'struct' || t.k === 'array';
export const isFunc = (t: CType): t is CType & { k: 'func' } => t.k === 'func';
export const isVoid = (t: CType): boolean => t.k === 'void';

/** an enum as its compatible integer type; other types unchanged */
export const intOf = (t: CType): CType & { k: 'int' } => (t.k === 'enum' ? (t.e.base as CType & { k: 'int' }) : (t as CType & { k: 'int' }));

export function isComplete(t: CType): boolean {
  switch (t.k) {
    case 'void':
      return false;
    case 'array':
      return (t.n !== null || !!t.vla) && isComplete(t.of);
    case 'struct':
      return t.s.complete;
    case 'enum':
      return t.e.complete;
    case 'func':
      return false;
    default:
      return true;
  }
}

export function sizeOf(t: CType, pos: Pos | null = null): number {
  switch (t.k) {
    case 'int':
    case 'float':
      return t.size;
    case 'ptr':
      return 4;
    case 'enum':
      return 4;
    case 'array':
      if (t.vla) return fail(pos, 'internal: the size of a variable length array is not a constant');
      if (t.n === null) return fail(pos, 'invalid application of sizeof to an incomplete array type');
      return t.n * sizeOf(t.of, pos);
    case 'struct':
      if (!t.s.complete) return fail(pos, `invalid application of sizeof to an incomplete type '${typeStr(t)}'`);
      return t.s.size;
    case 'void':
      return 1; // GNU: arithmetic on void* steps by 1
    case 'func':
      return 1;
  }
}

export function alignOf(t: CType, pos: Pos | null = null): number {
  switch (t.k) {
    case 'int':
    case 'float':
      return t.size;
    case 'ptr':
    case 'enum':
      return 4;
    case 'array':
      return alignOf(t.of, pos);
    case 'struct':
      if (!t.s.complete) return fail(pos, `invalid application of alignof to an incomplete type '${typeStr(t)}'`);
      return t.s.align;
    default:
      return 1;
  }
}

/** the wasm value type that holds a scalar of type t; null for aggregates and void */
export function wasmType(t: CType): 'i32' | 'i64' | 'f32' | 'f64' | null {
  switch (t.k) {
    case 'int':
      return t.size === 8 ? 'i64' : 'i32';
    case 'enum':
    case 'ptr':
      return 'i32';
    case 'float':
      return t.size === 4 ? 'f32' : 'f64';
    default:
      return null;
  }
}

/** the integer promotions (6.3.1.1): types of lower rank than int become int (all their values fit) */
export function promote(t: CType): CType {
  if (t.k === 'enum') return t.e.base;
  if (t.k === 'int' && t.rank < 3) return T.int;
  return t;
}

/** the usual arithmetic conversions (6.3.1.8): the common type of two arithmetic operands */
export function commonType(a: CType, b: CType): CType {
  if (isFloat(a) || isFloat(b)) {
    const fa = isFloat(a) ? a.size : 0,
      fb = isFloat(b) ? b.size : 0;
    if (a.k === 'float' && a.kind === 'ldouble') return a;
    if (b.k === 'float' && b.kind === 'ldouble') return b;
    return fa >= fb ? (isFloat(a) ? a : b) : b;
  }
  const x = promote(a) as CType & { k: 'int' },
    y = promote(b) as CType & { k: 'int' };
  if (x === y) return x;
  if (x.signed === y.signed) return x.rank >= y.rank ? x : y;
  const [u, s] = x.signed ? [y, x] : [x, y];
  if (u.rank >= s.rank) return u;
  if (s.size > u.size) return s;
  return unsignedOf(s);
}

export function unsignedOf(t: CType & { k: 'int' }): CType {
  switch (t.kind) {
    case 'char':
    case 'schar':
      return T.uchar;
    case 'short':
      return T.ushort;
    case 'int':
      return T.uint;
    case 'long':
      return T.ulong;
    case 'llong':
      return T.ullong;
    default:
      return t;
  }
}

/** type compatibility (6.2.7), ignoring qualifiers */
export function compatible(a: CType, b: CType): boolean {
  a = unqual(a);
  b = unqual(b);
  if (a === b) return true;
  if (a.k === 'enum' && b.k === 'int') return a.e.base === b;
  if (b.k === 'enum' && a.k === 'int') return b.e.base === a;
  if (a.k !== b.k) return false;
  switch (a.k) {
    case 'ptr':
      return compatible(a.to, (b as typeof a).to);
    case 'array': {
      const bb = b as typeof a;
      return compatible(a.of, bb.of) && (a.n === null || bb.n === null || a.n === bb.n);
    }
    case 'func': {
      const bb = b as typeof a;
      if (!compatible(a.ret, bb.ret)) return false;
      if (!a.proto || !bb.proto) return true;
      return a.variadic === bb.variadic && a.params.length === bb.params.length && a.params.every((p, i) => compatible(p, bb.params[i]));
    }
    case 'struct':
      return a.s === (b as typeof a).s;
    case 'enum':
      return a.e === (b as typeof a).e;
    case 'float':
      return a.kind === (b as typeof a).kind;
    default:
      return a === b;
  }
}

/** the composite of two compatible types (6.2.7): array sizes and prototypes are merged */
export function composite(a: CType, b: CType): CType {
  if (a.k === 'array' && b.k === 'array') return a.vla ? a : b.vla ? b : arrayOf(composite(a.of, b.of), a.n ?? b.n);
  if (a.k === 'func' && b.k === 'func') {
    if (!a.proto) return b;
    if (!b.proto) return a;
  }
  return a;
}

export function typeStr(t: CType): string {
  switch (t.k) {
    case 'void':
      return 'void';
    case 'int':
      return {
        bool: '_Bool', char: 'char', schar: 'signed char', uchar: 'unsigned char', short: 'short', ushort: 'unsigned short',
        int: 'int', uint: 'unsigned int', long: 'long', ulong: 'unsigned long', llong: 'long long', ullong: 'unsigned long long',
      }[t.kind];
    case 'float':
      return t.kind === 'ldouble' ? 'long double' : t.kind;
    case 'ptr':
      return t.to.k === 'func' ? `${typeStr(t.to.ret)} (*)(${paramsStr(t.to)})` : `${typeStr(t.to)} *`;
    case 'array':
      return `${typeStr(t.of)}[${t.vla ? '*' : (t.n ?? '')}]`;
    case 'func':
      return `${typeStr(t.ret)} (${paramsStr(t)})`;
    case 'struct':
      if (t.s.complex) return `${typeStr(t.s.complex)} _Complex`;
      return `${t.s.union ? 'union' : 'struct'} ${t.s.tag ?? '(anonymous)'}`;
    case 'enum':
      return `enum ${t.e.tag ?? '(anonymous)'}`;
  }
}
const paramsStr = (f: CType & { k: 'func' }) =>
  f.params.map(typeStr).join(', ') + (f.variadic ? (f.params.length ? ', ...' : '...') : !f.params.length && f.proto ? 'void' : '');

let structIds = 0;
export function newStruct(tag: string | null, union: boolean): StructInfo {
  return { tag, union, complete: false, fields: [], size: 0, align: 1, flexible: false, id: structIds++ };
}
export function newEnum(tag: string | null): EnumInfo {
  return { tag, complete: false, base: T.uint, id: structIds++ };
}

export interface MemberIn {
  name: string | null;
  type: CType;
  /** bitfield width, or null */
  width: number | null;
  /** _Alignas or __attribute__((aligned)) on the member */
  align: number;
  pos: Pos;
}

/**
 * Lay out a struct or union (SysV i386/Itanium rules, which clang uses on wasm32): members in order, each at the next
 * offset aligned to its alignment; a bitfield goes at the current bit offset unless it would cross a boundary of its
 * declared type's size, in which case it starts at the next such boundary; a zero-width bitfield moves to the next
 * boundary of its type; unnamed bitfields do not raise the struct's alignment. `packed` makes every alignment 1, and
 * a bitfield of a packed struct stays at the current bit offset even across a boundary, in an unaligned storage unit.
 * `maxAlign` (`#pragma pack(N)`) caps every member's alignment.
 */
export function layout(s: StructInfo, members: MemberIn[], opts: { packed: boolean; align: number; maxAlign?: number }): void {
  let bit = 0; // the current offset, in bits
  let align = 1;
  let size = 0;
  const fields: Field[] = [];
  members.forEach((m, idx) => {
    const t = m.type;
    if (t.k === 'array' && t.n === null) {
      if (idx !== members.length - 1 || s.union) fail(m.pos, 'flexible array member must be the last member of a struct');
      s.flexible = true;
    } else if (!isComplete(t)) fail(m.pos, `field '${m.name ?? ''}' has incomplete type '${typeStr(t)}'`);
    const a = opts.packed ? 1 : Math.min(Math.max(alignOf(t, m.pos), m.align), opts.maxAlign ?? Infinity);
    if (m.width !== null) {
      const unit = sizeOf(t) * 8;
      if (m.width > unit) fail(m.pos, `width of bit-field '${m.name ?? ''}' (${m.width} bits) exceeds the width of its type (${unit} bits)`);
      if (m.width === 0) {
        if (m.name) fail(m.pos, `named bit-field '${m.name}' has zero width`);
        if (!s.union) bit = Math.ceil(bit / unit) * unit;
        return;
      }
      let start = s.union ? 0 : bit;
      let unitStart = Math.floor(start / unit) * unit; // the storage unit holding it, aligned to the type's size
      if (Math.floor(start / unit) !== Math.floor((start + m.width - 1) / unit)) {
        if (opts.packed) {
          // packed: the field stays where it is, across a boundary of its type's size, as in GCC. Its storage unit is
          // then a unit of the type's size at a byte offset that holds the whole field (Wasm's loads and stores take
          // any address), placed to end at the field's last byte, so that it stays inside the struct where it can.
          // A field that spans more bytes than its type has gets a wider unit (2, 4 or 8 bytes), as GCC does.
          const last = Math.floor((start + m.width - 1) / 8);
          let size = unit;
          for (;;) {
            unitStart = Math.max(0, Math.min(Math.floor(start / 8), last + 1 - size / 8)) * 8;
            if (start - unitStart + m.width <= size) break;
            if (size === 64) fail(m.pos, `bit-field '${m.name ?? ''}' spans more than 8 bytes in a packed struct: not supported`);
            size *= 2;
          }
          if (size !== unit) {
            fields.push({ name: m.name, type: t, offset: unitStart / 8, bits: { width: m.width, shift: start - unitStart, size: size / 8 }, pos: m.pos });
            if (m.name) align = Math.max(align, a);
            bit = start + m.width;
            return;
          }
        } else {
          start = Math.ceil(start / unit) * unit;
          unitStart = start;
        }
      }
      fields.push({ name: m.name, type: t, offset: unitStart / 8, bits: { width: m.width, shift: start - unitStart }, pos: m.pos });
      if (m.name) align = Math.max(align, a);
      if (s.union) size = Math.max(size, Math.ceil(m.width / 8));
      else bit = start + m.width;
      return;
    }
    const off = s.union ? 0 : Math.ceil(Math.ceil(bit / 8) / a) * a;
    fields.push({ name: m.name, type: t, offset: off, bits: null, pos: m.pos });
    align = Math.max(align, a);
    const sz = t.k === 'array' && t.n === null ? 0 : sizeOf(t);
    if (s.union) size = Math.max(size, sz);
    else bit = (off + sz) * 8;
  });
  if (!s.union) size = Math.ceil(bit / 8);
  align = Math.max(align, opts.align);
  s.fields = fields;
  s.align = align;
  s.size = Math.ceil(size / align) * align;
  s.complete = true;
}

/** find a member by name, looking into anonymous struct and union members; the offsets add up */
export function findField(s: StructInfo, name: string): { field: Field; offset: number } | null {
  for (const f of s.fields) {
    if (f.name === name) return { field: f, offset: f.offset };
    if (f.name === null && f.type.k === 'struct' && !f.bits) {
      const r = findField(f.type.s, name);
      if (r) return { field: r.field, offset: f.offset + r.offset };
    }
  }
  return null;
}
