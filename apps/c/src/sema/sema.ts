// sema.ts — semantic analysis: the AST to the typed AST (tast.ts). One walk, in order, with scopes for ordinary
// identifiers and for tags. It resolves names to symbols, turns syntactic types into semantic ones (types.ts) and lays
// out structs, types every expression and makes every implicit conversion explicit (integer promotions, the usual
// arithmetic conversions, assignment conversions, decay), evaluates constant expressions, flattens initializers into
// (offset, type, expression) items, and records what codegen needs to choose storage and control flow: which locals
// have their address taken, and which functions need the basic-block scheme (goto, or a switch with nested cases).

import { CError, fail } from '../diag.ts';
import type { Pos } from '../diag.ts';
import type {
  Attr, Decl, DeclPart, DeclSpec, Declarator, Designator, Expr, External, FuncDef, Init, Quals, Stmt, TypeName, TypeSpec,
} from '../front/ast.ts';
import {
  PTRDIFF_T, SIZE_T, T, WCHAR_T, alignOf, arrayOf, complexOf, complexPart, isComplex, runtimeSized, vlaOf, commonType, compatible, composite, findField, intOf, isArith,
  isComplete, isFloat, isFunc, isInteger, isPtr, isScalar, isVoid, layout, newEnum, newStruct, promote, ptr, sizeOf,
  qualify, typeStr, unqual, quietNaN, signBit, toF32,
} from './types.ts';
import type { CType, EnumInfo, MemberIn, StructInfo } from './types.ts';
import type { CaseLabel, FnAttrs, InitItem, StrLit, Sym, TExpr, TFunc, TStmt, TUnit } from './tast.ts';

let symIds = 0;
const noAttrs = (): FnAttrs => ({ exportName: null, importModule: null, importName: null, visibility: null, noinline: false, weak: false, alias: null, ctor: null });

function newSym(name: string, kind: Sym['kind'], type: CType, pos: Pos, storage: Sym['storage'], linkage: Sym['linkage']): Sym {
  return {
    id: symIds++, name, kind, type, pos, storage, linkage, defined: false, init: null, addrTaken: false, align: 0,
    value: 0n, attrs: noAttrs(), tableRef: false, readonly: false, cg: null,
  };
}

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

interface SwitchCtx {
  cases: CaseLabel[];
  values: Map<string, Pos>;
  hasDefault: boolean;
}

interface FnCtx {
  sym: Sym;
  ret: CType;
  locals: Sym[];
  labels: Map<string, Pos>;
  gotos: { name: string; pos: Pos }[];
  needsCfg: boolean;
  switches: SwitchCtx[];
  /** the switch nesting depth at which each enclosing loop started (break inside a loop leaves the loop) */
  loops: number;
  breakables: number;
  /** the statements at the top level of the innermost switch body (case labels there keep the switch flat) */
  flatCases: Set<Stmt>;
}

export interface SemaOptions {
  /** a hosted program (the C library is linked): __builtin_abort calls abort, library builtins call the library */
  hosted?: boolean;
}

export function analyze(units: External[], opts: SemaOptions = {}): TUnit {
  return new Sema(opts).run(units);
}

const fnType = (ret: CType, params: CType[], variadic = false): CType & { k: 'func' } => ({ k: 'func', ret, params, variadic, proto: true });
const CHARP = ptr(T.char),
  VOIDP = ptr(T.void);
/**
 * library functions GCC also knows as __builtin_NAME: a call of the builtin calls the library's function, declared
 * with this type when the program has not declared it
 */
const LIB_BUILTINS: Record<string, CType & { k: 'func' }> = {
  abort: fnType(T.void, []),
  exit: fnType(T.void, [T.int]),
  abs: fnType(T.int, [T.int]),
  labs: fnType(T.long, [T.long]),
  llabs: fnType(T.llong, [T.llong]),
  malloc: fnType(VOIDP, [SIZE_T]),
  calloc: fnType(VOIDP, [SIZE_T, SIZE_T]),
  realloc: fnType(VOIDP, [VOIDP, SIZE_T]),
  free: fnType(T.void, [VOIDP]),
  memcmp: fnType(T.int, [VOIDP, VOIDP, SIZE_T]),
  memchr: fnType(VOIDP, [VOIDP, T.int, SIZE_T]),
  strlen: fnType(SIZE_T, [CHARP]),
  strcmp: fnType(T.int, [CHARP, CHARP]),
  strncmp: fnType(T.int, [CHARP, CHARP, SIZE_T]),
  strcpy: fnType(CHARP, [CHARP, CHARP]),
  strncpy: fnType(CHARP, [CHARP, CHARP, SIZE_T]),
  strcat: fnType(CHARP, [CHARP, CHARP]),
  strncat: fnType(CHARP, [CHARP, CHARP, SIZE_T]),
  strchr: fnType(CHARP, [CHARP, T.int]),
  strrchr: fnType(CHARP, [CHARP, T.int]),
  strstr: fnType(CHARP, [CHARP, CHARP]),
  printf: fnType(T.int, [CHARP], true),
  sprintf: fnType(T.int, [CHARP, CHARP], true),
  snprintf: fnType(T.int, [CHARP, SIZE_T, CHARP], true),
  puts: fnType(T.int, [CHARP]),
  putchar: fnType(T.int, [T.int]),
};
/** the C library's helper behind __builtin_{add,sub,mul}_overflow (libc/overlay/src/overflow.c) */
const OVERFLOW_FN = fnType(T.int, [T.int, T.ullong, T.int, T.ullong, T.int, VOIDP, T.int, T.int]);

class Sema {
  declare scopes: Map<string, Sym>[];
  declare tags: Map<string, CType>[];
  declare fn: FnCtx | null;
  declare unit: TUnit;
  declare strings: Map<string, StrLit>;
  declare caseIds: number;
  /** initializing a static object (a flexible array member may be initialized) */
  declare staticInit: boolean;
  /** the hidden declarations that evaluate variable length arrays' lengths, to put before the statement that needs them */
  declare vlaStmts: TStmt[];
  declare opts: SemaOptions;
  constructor(opts: SemaOptions = {}) {
    this.opts = opts;
    this.scopes = [new Map()];
    this.tags = [new Map()];
    this.fn = null;
    this.unit = { globals: [], funcSyms: [], funcs: [], strings: [], warnings: [] };
    this.strings = new Map();
    this.caseIds = 0;
    this.staticInit = false;
    this.vlaStmts = [];
    const va = newSym('__builtin_va_list', 'typedef', ptr(T.char), { file: '<built-in>', line: 0, col: 0 }, 'global', 'none');
    va.innerQuals = false;
    va.topQuals = false;
    this.scopes[0].set(va.name, va);
  }

  warn(pos: Pos, msg: string): void {
    this.unit.warnings.push(`${pos.file}:${pos.line}:${pos.col}: warning: ${msg}`);
  }

  run(units: External[]): TUnit {
    for (const u of units) {
      if (u.k === 'funcdef') this.funcDef(u);
      else this.decl(u, true);
    }
    // tentative definitions become definitions with zero initializers (6.9.2)
    for (const s of this.scopes[0].values())
      if (s.kind === 'var' && !s.defined && s.linkage !== 'none' && (s as Sym & { tentative?: boolean }).tentative) {
        s.defined = true;
        if (s.type.k === 'array' && s.type.n === null) s.type = arrayOf(s.type.of, 1);
        if (!isComplete(s.type)) fail(s.pos, `tentative definition has type '${typeStr(s.type)}' that is never completed`);
      }
    // an alias names a definition of this unit (GCC: "alias must point to a defined variable or function")
    for (const s of this.scopes[0].values())
      if (s.attrs.alias) {
        let t = this.scopes[0].get(s.attrs.alias);
        for (let n = 0; t && t.attrs.alias && t.aliasOf === undefined && n < 100; n++) t = this.scopes[0].get(t.attrs.alias);
        if (t?.aliasOf) t = t.aliasOf;
        if (!t || !t.defined || t.attrs.alias) fail(s.pos, `alias '${s.name}' must point to a defined variable or function ('${s.attrs.alias}')`);
        if (t.kind !== s.kind) fail(s.pos, `alias '${s.name}' and its target '${t.name}' are different kinds of symbol`);
        s.aliasOf = t;
      }
    return this.unit;
  }

  // ------------------------------------------------------------------ scopes
  push(): void {
    this.scopes.push(new Map());
    this.tags.push(new Map());
  }
  pop(): void {
    this.scopes.pop();
    this.tags.pop();
  }
  lookup(name: string): Sym | null {
    for (let k = this.scopes.length - 1; k >= 0; k--) {
      const s = this.scopes[k].get(name);
      if (s) return s;
    }
    return null;
  }
  lookupTag(name: string): CType | null {
    for (let k = this.tags.length - 1; k >= 0; k--) {
      const t = this.tags[k].get(name);
      if (t) return t;
    }
    return null;
  }
  get atFile(): boolean {
    return this.scopes.length === 1;
  }

  // ------------------------------------------------------------------ types from syntax
  /** GCC's mode attribute on an integer or enum type: the integer type of that width and the same signedness (QI 8
   *  bits, HI 16, SI 32, DI 64, byte, word and pointer as on wasm32); other modes, and other types, are refused */
  withMode(t: CType, attrs: Attr[]): CType {
    const m = attrs.find(a => a.name === 'mode');
    if (!m) return t;
    const name = String(m.args[0] ?? '').replace(/^__(.*)__$/, '$1');
    const modes: Record<string, number> = { QI: 1, HI: 2, SI: 4, DI: 8, byte: 1, word: 4, pointer: 4 };
    const size = Object.hasOwn(modes, name) ? modes[name] : undefined;
    // (an enum becomes the integer type of that width, with the signedness of the enum's compatible type)
    const it = t.k === 'enum' ? t.e.base : t;
    if (!size || it.k !== 'int' || it.kind === 'bool') fail(m.pos, `__attribute__((mode(${name}))) is not supported`);
    const s = it.signed;
    return size === 1 ? (s ? T.schar : T.uchar) : size === 2 ? (s ? T.short : T.ushort) : size === 4 ? (s ? T.int : T.uint) : s ? T.llong : T.ullong;
  }

  baseType(spec: DeclSpec): CType {
    return qualify(this.withMode(this.baseType0(spec), spec.attrs), spec.quals);
  }

  baseType0(spec: DeclSpec): CType {
    const ts = spec.type;
    switch (ts.k) {
      case 'base':
        if (ts.name === 'cfloat' || ts.name === 'cdouble' || ts.name === 'cldouble') return complexOf(T[ts.name.slice(1) as 'float']);
        return T[ts.name === '_Bool' ? 'bool' : ts.name];
      case 'typedef': {
        const s = this.lookup(ts.name);
        if (!s || s.kind !== 'typedef') return fail(ts.pos, `unknown type name '${ts.name}'`);
        return s.type;
      }
      case 'typeof':
        if (ts.type) return this.typeName(ts.type);
        return this.expr(ts.expr!).type;
      case 'struct':
        return this.structType(ts);
      case 'enum':
        return this.enumType(ts);
    }
  }

  structType(ts: TypeSpec & { k: 'struct' }): CType {
    let t: CType | null = null;
    if (ts.tag) {
      // a definition or a bare `struct S;` declares in the current scope; a reference finds the visible one
      const here = this.tags[this.tags.length - 1].get(ts.tag);
      if (ts.members) t = here ?? null;
      else t = this.lookupTag(ts.tag);
      if (t && (t.k !== 'struct' || t.s.union !== ts.union)) fail(ts.pos, `use of '${ts.tag}' with tag type that does not match previous declaration`);
      if (t && ts.members && t.k === 'struct' && t.s.complete) fail(ts.pos, `redefinition of '${ts.union ? 'union' : 'struct'} ${ts.tag}'`);
    }
    if (!t) {
      t = { k: 'struct', s: newStruct(ts.tag, ts.union) };
      if (ts.tag) this.tags[this.tags.length - 1].set(ts.tag, t);
    }
    if (ts.members) {
      const s = (t as CType & { k: 'struct' }).s;
      const members: MemberIn[] = [];
      for (const m of ts.members) {
        const base = this.baseType(m.spec);
        const malign = this.alignSpec(m.spec);
        if (!m.decls.length) {
          // an anonymous struct or union member (C11), or a declaration that declares nothing
          if (base.k === 'struct' && m.spec.type.k === 'struct' && !m.spec.type.tag)
            members.push({ name: null, type: base, width: null, align: malign, pos: m.pos });
          continue;
        }
        for (const { decl, width } of m.decls) {
          const type = this.declType(base, decl);
          if (isFunc(type)) fail(decl.pos, `field '${decl.name}' declared as a function`);
          // GCC lays out such a struct at run time; clang refuses it, and so does ctk-c
          if (runtimeSized(type)) fail(decl.pos, "fields must have a constant size: 'variable length array in structure' extension will never be supported");
          let w: number | null = null;
          if (width) {
            if (!isInteger(type)) fail(decl.pos, `bit-field '${decl.name ?? ''}' has non-integral type '${typeStr(type)}'`);
            w = Number(this.intConst(width));
            if (w < 0) fail(width.pos, `bit-field '${decl.name ?? ''}' has negative width`);
          }
          members.push({ name: decl.name, type, width: w, align: Math.max(malign, this.attrAlign(decl.attrs)), pos: decl.pos });
        }
      }
      const names = new Set<string>();
      for (const m of members)
        if (m.name) {
          if (names.has(m.name)) fail(m.pos, `duplicate member '${m.name}'`);
          names.add(m.name);
        }
      // `#pragma pack(1)` is `packed`; pack(N) caps every member's alignment at N
      const packed = ts.attrs.some(a => a.name === 'packed') || ts.pack === 1;
      layout(s, members, { packed, align: this.attrAlign(ts.attrs), maxAlign: ts.pack });
    }
    return t;
  }

  enumType(ts: TypeSpec & { k: 'enum' }): CType {
    let t: CType | null = null;
    if (ts.tag) {
      t = ts.items ? (this.tags[this.tags.length - 1].get(ts.tag) ?? null) : this.lookupTag(ts.tag);
      if (t && t.k !== 'enum') fail(ts.pos, `use of '${ts.tag}' with tag type that does not match previous declaration`);
    }
    if (!t) {
      t = { k: 'enum', e: newEnum(ts.tag) };
      if (ts.tag) this.tags[this.tags.length - 1].set(ts.tag, t);
    }
    if (ts.items) {
      const e = (t as CType & { k: 'enum' }).e as EnumInfo;
      if (e.complete) fail(ts.pos, `redefinition of 'enum ${ts.tag}'`);
      let next = 0n;
      let min = 0n,
        max = 0n;
      for (const it of ts.items) {
        if (it.value) next = this.intConst(it.value);
        const s = newSym(it.name, 'enumconst', T.int, it.pos, 'global', 'none');
        s.value = next;
        this.declareLocal(s);
        if (next < min) min = next;
        if (next > max) max = next;
        next++;
      }
      // as GCC and clang: unsigned int when no value is negative (so a bit-field of the type zero-extends), else int
      e.base = min < 0n ? T.int : T.uint;
      e.complete = true;
    }
    return t;
  }

  declareLocal(s: Sym): void {
    const scope = this.scopes[this.scopes.length - 1];
    const old = scope.get(s.name);
    if (old && !(old.kind === 'typedef' && s.kind === 'typedef' && compatible(old.type, s.type)))
      fail(s.pos, `redefinition of '${s.name}'`);
    scope.set(s.name, s);
  }

  alignSpec(spec: DeclSpec): number {
    let a = this.attrAlign(spec.attrs);
    for (const x of spec.align) {
      const v = 'spec' in x ? alignOf(this.typeName(x as TypeName)) : Number(this.intConst(x as Expr));
      if (v && (v & (v - 1)) !== 0) fail(spec.pos, 'requested alignment is not a power of 2');
      a = Math.max(a, v);
    }
    return a;
  }

  attrAlign(attrs: Attr[]): number {
    let a = 0;
    for (const at of attrs)
      if (at.name === 'aligned') a = Math.max(a, at.args.length ? Number(this.intConst(at.args[0] as Expr)) : 16);
    return a;
  }

  /** whether a declarator declares a const object: its outermost derivation that is not an array decides */
  /**
   * C3: does a written type have a qualifier below its top level (`const char *`, `int *const *`), directly or
   * through a typedef? CType keeps no qualifiers, so such a type cannot be told from the unqualified one where C
   * distinguishes them (_Generic, __builtin_types_compatible_p). An array's qualifiers are its element's; the
   * parameters of a function type are not looked at (a typedef or variable that is not known counts as qualified).
   */
  innerQuals(spec: DeclSpec, d: Declarator): boolean {
    const any = (q: Quals) => q.const || q.volatile || q.restrict || q.atomic;
    let below = false;
    for (const p of d.parts) {
      if (p.k === 'array') continue;
      if (below && p.k === 'ptr' && any(p.quals)) return true;
      below = true;
    }
    const td = spec.type.k === 'typedef' ? this.lookup(spec.type.name) : undefined;
    if (td && td.innerQuals !== false) return true;
    return below && (any(spec.quals) || (td?.readonly ?? false) || (td?.topQuals ?? false));
  }

  /** C3: is a written type qualified at its top level (an array: its element)? */
  topQualified(spec: DeclSpec, d: Declarator): boolean {
    const any = (q: Quals) => q.const || q.volatile || q.restrict || q.atomic;
    for (const p of d.parts) {
      if (p.k === 'ptr') return any(p.quals);
      if (p.k === 'func') return false;
    }
    if (any(spec.quals)) return true;
    const td = spec.type.k === 'typedef' ? this.lookup(spec.type.name) : undefined;
    return !!td && (td.readonly || td.topQuals === true);
  }

  /**
   * C3: are the qualifiers below the top level of an expression's type known to be none? A variable declared without
   * them (an array: and without element qualifiers, which its conversion to a pointer puts below the top), a cast to a
   * type without them, a string literal; anything else is not known.
   */
  qualsKnown(e: Expr): boolean {
    if (e.k === 'str') return true;
    if (e.k === 'cast') return !this.innerQuals(e.type.spec, e.type.decl);
    if (e.k === 'ident') {
      const s = this.lookup(e.name);
      return !!s && s.kind === 'var' && s.innerQuals === false && !(s.type.k === 'array' && s.readonly);
    }
    return false;
  }

  topConst(spec: DeclSpec, d: Declarator): boolean {
    for (const p of d.parts) {
      if (p.k === 'ptr') return p.quals.const;
      if (p.k === 'func') return false;
    }
    if (spec.quals.const) return true;
    if (spec.type.k === 'typedef') return this.lookup(spec.type.name)?.readonly ?? false;
    return false;
  }

  /** apply a declarator's derivations to a base type */
  declType(base: CType, d: Declarator): CType {
    let t = this.withMode(base, d.attrs ?? []);
    for (let k = d.parts.length - 1; k >= 0; k--) t = this.derive(d.parts[k], t, d);
    return t;
  }

  derive(p: DeclPart, t: CType, d: Declarator): CType {
    switch (p.k) {
      case 'ptr':
        return qualify(ptr(t), p.quals);
      case 'array': {
        if (isFunc(t)) fail(p.pos, `'${d.name ?? 'type name'}' declared as array of functions`);
        if (isVoid(t)) fail(p.pos, `array has incomplete element type 'void'`);
        if (!p.size) return arrayOf(t, null);
        const te = this.value(p.size);
        const c = constValue(te);
        if (!c || c.k !== 'int') {
          // a variable length array: its length is evaluated once, where the declaration (or the type name) is, into a
          // hidden local that the type refers to
          if (!this.fn) return fail(p.pos, 'variable length array declaration not allowed at file scope');
          if (!isInteger(te.type)) fail(p.pos, `size of array has non-integer type '${typeStr(te.type)}'`);
          const h = newSym(`__vla${symIds}`, 'var', SIZE_T, p.pos, 'local', 'none');
          this.fn.locals.push(h);
          this.vlaStmts.push({ k: 'decl', sym: h, init: [{ offset: 0, type: SIZE_T, e: this.convert(te, SIZE_T), bits: null }], pos: p.pos });
          return vlaOf(t, { k: 'rval', e: { k: 'var', sym: h, type: SIZE_T, pos: p.pos }, type: SIZE_T, pos: p.pos });
        }
        if (isInt(te.type) && te.type.signed && c.v < 0n) fail(p.pos, `'${d.name ?? 'array'}' declared as an array with a negative size`);
        return arrayOf(t, Number(c.v));
      }
      case 'func': {
        if (isFunc(t)) fail(p.pos, 'function cannot return function type');
        if (t.k === 'array') fail(p.pos, 'function cannot return array type');
        const params: CType[] = [];
        for (const prm of p.params) {
          let pt = this.declType(this.baseType(prm.spec), prm.decl);
          pt = adjustParam(pt);
          if (isVoid(pt)) fail(prm.pos, "'void' must be the first and only parameter if specified");
          params.push(pt);
        }
        return { k: 'func', ret: t, params, variadic: p.variadic, proto: p.proto };
      }
    }
  }

  typeName(tn: TypeName): CType {
    return this.declType(this.baseType(tn.spec), tn.decl);
  }

  // ------------------------------------------------------------------ declarations
  decl(d: Decl, fileScope: boolean): TStmt[] {
    const out: TStmt[] = [];
    if (d.k === 'static_assert') {
      if (this.intConst(d.cond) === 0n) fail(d.pos, `static assertion failed${d.msg !== null ? `: ${d.msg}` : ''}`);
      return out;
    }
    const base = this.baseType(d.spec);
    const align = this.alignSpec(d.spec);
    for (const id of d.decls) {
      let type = this.declType(base, id.decl);
      if (this.vlaStmts.length) out.push(...this.vlaStmts.splice(0));
      const name = id.decl.name!;
      const pos = id.decl.pos;
      const attrs = [...d.spec.attrs, ...id.decl.attrs];
      if (d.spec.storage === 'typedef') {
        const s = newSym(name, 'typedef', type, pos, 'global', 'none');
        s.readonly = this.topConst(d.spec, id.decl);
        s.innerQuals = this.innerQuals(d.spec, id.decl);
        s.topQuals = this.topQualified(d.spec, id.decl);
        this.declareLocal(s);
        continue;
      }
      // _Thread_local: a module has one thread, so a thread's object is the object (as wasi-libc's single-threaded build)
      if (isFunc(type)) {
        if (!fileScope && d.spec.storage === 'static') fail(pos, 'function declared in block scope cannot have static storage class');
        this.declareFunc(name, type, pos, d.spec.storage === 'static', attrs);
        continue;
      }
      const sym = this.declareVar(name, type, pos, d.spec, fileScope, id.init !== null);
      if (sym.storage === 'global' && sym.linkage !== 'none') {
        this.symAttrs(sym, attrs, pos);
        if (sym.attrs.alias) {
          if (id.init) fail(pos, `alias '${name}' cannot have an initializer`);
          delete (sym as Sym & { tentative?: boolean }).tentative;
        }
      }
      sym.align = Math.max(sym.align, align, this.attrAlign(attrs));
      if (this.topConst(d.spec, id.decl)) sym.readonly = true;
      sym.innerQuals = this.innerQuals(d.spec, id.decl);
      if (runtimeSized(sym.type)) {
        // a variable length array: allocated on the stack where its declaration is reached (lower.ts)
        if (sym.storage !== 'local') fail(pos, `variable length array '${name}' must have automatic storage duration`);
        if (id.init) fail(pos, `variable-sized object '${name}' may not be initialized`);
        out.push({ k: 'decl', sym, init: null, pos, vlaSize: this.sizeExpr(sym.type, pos) });
        continue;
      }
      if (id.init) {
        if (sym.storage === 'global' && sym.defined && sym.init) fail(pos, `redefinition of '${name}'`);
        const items: InitItem[] = [];
        // a static object may initialize a flexible array member (GNU; the object grows to hold it)
        this.staticInit = sym.storage === 'global';
        const t2 = this.initializer(sym.type, id.init, 0, items);
        this.staticInit = false;
        if (t2 !== sym.type) sym.type = t2;
        if (sym.storage === 'global') {
          const flat = flattenStatic(items);
          for (const it of flat) this.checkStaticInit(it);
          sym.init = flat;
          sym.defined = true;
        } else out.push({ k: 'decl', sym, init: items, pos });
      } else if (sym.storage === 'local') {
        if (!isComplete(sym.type)) fail(pos, `variable has incomplete type '${typeStr(sym.type)}'`);
        out.push({ k: 'decl', sym, init: null, pos });
      }
      void type;
    }
    return out;
  }

  declareFunc(name: string, type: CType, pos: Pos, isStatic: boolean, attrs: Attr[]): Sym {
    const file = this.scopes[0];
    let s = file.get(name);
    if (s && s.kind !== 'func') fail(pos, `redefinition of '${name}' as a different kind of symbol`);
    if (s) {
      if (!compatible(s.type, type)) fail(pos, `conflicting types for '${name}'`);
      s.type = composite(s.type, type);
    } else {
      s = newSym(name, 'func', type, pos, 'global', isStatic ? 'internal' : 'external');
      file.set(name, s);
      this.unit.funcSyms.push(s);
    }
    if (!this.atFile) this.scopes[this.scopes.length - 1].set(name, s);
    this.symAttrs(s, attrs, pos);
    return s;
  }

  /** the attributes of a function or a global variable that the linker and the start-up code read */
  symAttrs(s: Sym, attrs: Attr[], pos: Pos): void {
    for (const a of attrs) {
      const str = typeof a.args[0] === 'string' ? (a.args[0] as string) : null;
      if (a.name === 'visibility') s.attrs.visibility = str;
      else if (a.name === 'export_name') s.attrs.exportName = str;
      else if (a.name === 'import_module') s.attrs.importModule = str;
      else if (a.name === 'import_name') s.attrs.importName = str;
      else if (a.name === 'noinline' || a.name === 'noipa') s.attrs.noinline = true;
      else if (a.name === 'weak') s.attrs.weak = true;
      else if (a.name === 'alias') {
        if (str === null) fail(a.pos, "the argument of __attribute__((alias)) must be a string");
        if (s.defined && !s.attrs.alias) fail(pos, `redefinition of '${s.name}'`);
        if (s.storage !== 'global' || s.linkage === 'none') fail(pos, `alias '${s.name}' must be a function or a global variable`);
        s.attrs.alias = str;
        s.defined = true;
      } else if (a.name === 'constructor') {
        if (s.kind !== 'func') fail(a.pos, "__attribute__((constructor)) applies to functions");
        let prio = 65535;
        if (a.args.length) {
          const c = typeof a.args[0] === 'string' ? null : constValue(this.value(a.args[0] as Expr));
          if (!c || c.k !== 'int') return fail(a.pos, 'the priority of __attribute__((constructor)) must be an integer constant');
          prio = Number(c.v);
        }
        s.attrs.ctor = prio;
      }
    }
  }

  declareVar(name: string, type: CType, pos: Pos, spec: DeclSpec, fileScope: boolean, hasInit: boolean): Sym {
    if (isVoid(type)) fail(pos, `variable has incomplete type 'void'`);
    const storage = spec.storage;
    if (fileScope || storage === 'extern') {
      if (storage === 'auto' || storage === 'register') fail(pos, `illegal storage class on file-scoped variable`);
      if (!fileScope && hasInit) fail(pos, "'extern' variable cannot have an initializer");
      const file = this.scopes[0];
      let s = file.get(name);
      if (s && s.kind !== 'var') fail(pos, `redefinition of '${name}' as a different kind of symbol`);
      if (s) {
        if (!compatible(s.type, type)) fail(pos, `redefinition of '${name}' with a different type: '${typeStr(type)}' vs '${typeStr(s.type)}'`);
        s.type = composite(s.type, type);
      } else {
        s = newSym(name, 'var', type, pos, 'global', storage === 'static' ? 'internal' : 'external');
        file.set(name, s);
        this.unit.globals.push(s);
      }
      if (fileScope && storage !== 'extern' && !hasInit) (s as Sym & { tentative?: boolean }).tentative = true;
      if (!fileScope) this.scopes[this.scopes.length - 1].set(name, s);
      return s;
    }
    if (storage === 'static') {
      const s = newSym(name, 'var', type, pos, 'global', 'none');
      this.declareLocal(s);
      this.unit.globals.push(s);
      s.defined = true;
      if (!hasInit) {
        if (!isComplete(type)) fail(pos, `variable has incomplete type '${typeStr(type)}'`);
        s.init = [];
      }
      return s;
    }
    const s = newSym(name, 'var', type, pos, 'local', 'none');
    if (type.k === 'struct' || type.k === 'array') s.addrTaken = true;
    this.declareLocal(s);
    this.fn!.locals.push(s);
    return s;
  }

  funcDef(f: FuncDef): void {
    const base = this.baseType(f.spec);
    if (f.spec.implicitInt) this.warn(f.pos, `type specifier missing, defaults to 'int'`);
    const type = this.declType(base, f.decl);
    if (!isFunc(type)) fail(f.decl.pos, 'expected a function declarator');
    const ft = type as CType & { k: 'func' };
    const name = f.decl.name!;
    const fpart0 = f.decl.parts[0] as DeclPart & { k: 'func' };
    // an old-style definition: callers pass the parameters' promoted types (float as double, char as int), which is
    // the function's type; the body sees the declared types (converted on entry, below)
    // (so is a definition with an empty parameter list, `int f() { … }`: it has no prototype, calls are not checked)
    const kr = !!fpart0.kr || (!fpart0.proto && !fpart0.params.length);
    const abi = kr ? ft.params.map(t => (t.k === 'float' && t.kind === 'float' ? T.double : isInteger(t) ? promote(t) : t)) : ft.params;
    const sym = this.declareFunc(name, { ...ft, params: abi, proto: true }, f.decl.pos, f.spec.storage === 'static', [...f.spec.attrs, ...f.decl.attrs]);
    if (kr) sym.oldStyle = true;
    if (sym.defined) fail(f.decl.pos, `redefinition of '${name}'`);
    sym.defined = true;
    sym.pos = f.decl.pos;
    if (ft.ret.k !== 'void' && !isComplete(ft.ret)) fail(f.decl.pos, `incomplete result type '${typeStr(ft.ret)}' in function definition`);
    const fpart = f.decl.parts[0] as DeclPart & { k: 'func' };
    this.fn = {
      sym, ret: ft.ret, locals: [], labels: new Map(), gotos: [], needsCfg: false, switches: [], loops: 0, breakables: 0,
      flatCases: new Set(),
    };
    this.push();
    const params: Sym[] = [];
    const entry: TStmt[] = [];
    fpart.params.forEach((p, i) => {
      const pt = ft.params[i];
      const ppos = p.decl.pos ?? p.pos;
      if (!isComplete(pt)) fail(p.pos, `variable has incomplete type '${typeStr(pt)}'`);
      if (kr && abi[i] !== pt) {
        // an old-style parameter whose declared type is not its promoted type: the promoted value arrives in a
        // parameter of its own, and a local of the declared type, with the parameter's name, holds it converted
        const raw = newSym(`__param${i}`, 'var', abi[i], ppos, 'param', 'none');
        params.push(raw);
        const local = newSym(p.decl.name!, 'var', pt, ppos, 'local', 'none');
        local.readonly = this.topConst(p.spec, p.decl);
        local.innerQuals = this.innerQuals(p.spec, p.decl);
        this.declareLocal(local);
        this.fn!.locals.push(local);
        const v: TExpr = { k: 'rval', e: { k: 'var', sym: raw, type: raw.type, pos: ppos }, type: raw.type, pos: ppos };
        entry.push({ k: 'decl', sym: local, init: [{ offset: 0, type: pt, e: this.convert(v, pt), bits: null }], pos: ppos });
        return;
      }
      const ps = newSym(p.decl.name ?? `__param${i}`, 'var', pt, ppos, 'param', 'none');
      ps.readonly = this.topConst(p.spec, p.decl) && !p.decl.parts.some(q => q.k === 'array');
      // an array parameter is a pointer: its element's qualifiers are the pointee's
      ps.innerQuals = this.innerQuals(p.spec, p.decl) || (this.topConst(p.spec, p.decl) && p.decl.parts.some(q => q.k === 'array'));
      if (pt.k === 'struct') ps.addrTaken = true;
      if (p.decl.name) this.declareLocal(ps);
      params.push(ps);
    });
    // __func__ (6.4.2.2): a static array with the function's name
    const units = [...new TextEncoder().encode(name), 0];
    const fnName = newSym('__func__', 'var', arrayOf(T.char, units.length), f.pos, 'global', 'none');
    fnName.defined = true;
    fnName.init = [{ offset: 0, type: fnName.type, e: { k: 'str', lit: this.strLit(units, 1), type: fnName.type, pos: f.pos }, bits: null }];
    this.scopes[this.scopes.length - 1].set('__func__', fnName);
    this.unit.globals.push(fnName);
    const body = this.block(f.body, false);
    if (entry.length) (body as TStmt & { k: 'block' }).items.unshift(...entry);
    this.pop();
    for (const g of this.fn.gotos) if (!this.fn.labels.has(g.name)) fail(g.pos, `use of undeclared label '${g.name}'`);
    this.unit.funcs.push({ sym, params, body: body as TStmt & { k: 'block' }, locals: this.fn.locals, needsCfg: this.fn.needsCfg });
    this.fn = null;
  }

  // ------------------------------------------------------------------ initializers
  /**
   * Flatten an initializer for an object of type t at byte offset `off` into `out`. Returns the type, completed if it
   * was an array of unknown size.
   */
  initializer(t: CType, init: Init, off: number, out: InitItem[]): CType {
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
  }

  stringInit(t: CType & { k: 'array' }, str: Expr & { k: 'str' }, off: number, out: InitItem[]): CType {
    const lit = this.strLitOf(str);
    let n = t.n;
    if (n === null) n = lit.units.length;
    const type = arrayOf(t.of, n);
    out.push({ offset: off, type, e: { k: 'str', lit, type: arrayOf(t.of, lit.units.length), pos: str.pos }, bits: null });
    return type;
  }

  /**
   * Fill the aggregate t (at `off`) from items[i…]. `braced`: the items are t's own brace list (consume them all);
   * otherwise t's braces were elided and filling stops at t's end or at a designator. `desig`: designators to apply
   * to the first item (the rest of a nested designation). Returns the next item index and t's (completed) type.
   */
  fillAggregate(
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
  }

  fillMember(f: StructInfo['fields'][0], off: number, items: { desig: Designator[]; init: Init }[], i: number, desig: Designator[] | null, out: InitItem[]): number {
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
  }

  /**
   * initialize one subobject of type t from items[i] (with brace elision); returns the next item index. desig: the
   * rest of items[i]'s designation, [] when its designation has been used up (it chose this subobject), null when the
   * item is not designated
   */
  fillOne(t: CType, off: number, items: { desig: Designator[]; init: Init }[], i: number, desig: Designator[] | null, out: InitItem[]): number {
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
  }

  /** a static object's initializer must be constant */
  checkStaticInit(it: InitItem): void {
    if (it.e.k === 'str' && it.type.k === 'array') return;
    if (it.type.k === 'struct') {
      fail(it.e.pos, 'initializer element is not a compile-time constant');
    }
    const c = constValue(it.e);
    if (!c) fail(it.e.pos, 'initializer element is not a compile-time constant');
    if (c!.k === 'addr' && it.type.k !== 'ptr' && !(isInteger(it.type) && sizeOf(it.type) === 4))
      fail(it.e.pos, 'initializer element is not a compile-time constant');
  }

  zero(t: CType, pos: Pos): TExpr {
    if (isFloat(t)) return { k: 'float', value: 0, type: t, pos };
    return { k: 'int', value: 0n, type: t, pos };
  }

  strLit(units: number[], size: 1 | 2 | 4): StrLit {
    const key = `${size}:${units.join(',')}`;
    let s = this.strings.get(key);
    if (!s) {
      s = { units, size, id: this.unit.strings.length };
      this.strings.set(key, s);
      this.unit.strings.push(s);
    }
    return s;
  }
  strLitOf(e: Expr & { k: 'str' }): StrLit {
    return this.strLit(e.units, e.prefix === '' ? 1 : e.prefix === 'u' ? 2 : 4);
  }

  // ------------------------------------------------------------------ statements
  block(b: Stmt & { k: 'block' }, scope = true): TStmt {
    if (scope && !b.noScope) this.push();
    const items: TStmt[] = [];
    for (const it of b.items) {
      if (it.k === 'decl' || it.k === 'static_assert') items.push(...this.decl(it as Decl, false));
      else items.push(this.stmt(it as Stmt));
    }
    if (scope && !b.noScope) this.pop();
    return { k: 'block', items, pos: b.pos };
  }

  cond(e: Expr): TExpr {
    let c = this.value(e);
    if (isComplex(c.type)) c = this.convert(c, T.bool);
    if (!isScalar(c.type)) fail(e.pos, `statement requires expression of scalar type ('${typeStr(c.type)}' invalid)`);
    return c;
  }

  /**
   * An asm statement. ctk-c assembles nothing: it accepts the two forms wasi-libc's members use, which need no
   * assembler. An empty template is a compiler barrier (musl's explicit_bzero: `__asm__ __volatile__ ("" : : "r"(d) :
   * "memory")`): its inputs are evaluated and nothing is emitted, which holds as long as no pass removes the stores
   * before it (there, the call to memset, which no pass removes). The Wasm text `global.get __stack_pointer; local.set %0` (musl's
   * __init_tls.c) reads the stack pointer, which `__builtin_frame_address(0)` is. Anything else is refused.
   */
  asm(s: Stmt & { k: 'asm' }): TStmt {
    const pos = s.pos;
    const lines = s.template
      .split('\n')
      .map(l => l.trim())
      .filter(l => l);
    if (!lines.length && !s.outputs.length) {
      const items: TStmt[] = s.inputs.map(o => ({ k: 'expr', e: { k: 'cast', e: this.value(o.e), type: T.void, pos }, pos }));
      return { k: 'block', items, pos };
    }
    const spRead = ['.globaltype __stack_pointer, i32', 'global.get __stack_pointer', 'local.set %0'];
    if (s.outputs.length === 1 && !s.inputs.length && (lines.join('\n') === spRead.join('\n') || lines.join('\n') === spRead.slice(1).join('\n'))) {
      const sp: TExpr = { k: 'builtin', name: 'frame_address', args: [], type: VOIDP, pos };
      const out = this.expr(s.outputs[0].e);
      return { k: 'expr', e: { k: 'assign', l: out, r: this.convert(sp, out.type), type: out.type, pos }, pos };
    }
    return fail(pos, 'inline assembly is not supported (only an empty template, a compiler barrier, and reading __stack_pointer)');
  }

  stmt(s: Stmt): TStmt {
    const mark = this.vlaStmts.length;
    const r = this.stmt0(s);
    if (this.vlaStmts.length > mark) return { k: 'block', items: [...this.vlaStmts.splice(mark), r], pos: s.pos };
    return r;
  }

  stmt0(s: Stmt): TStmt {
    const fn = this.fn!;
    const pos = s.pos;
    switch (s.k) {
      case 'block':
        return this.block(s);
      case 'expr':
        return { k: 'expr', e: this.expr(s.e), pos };
      case 'asm':
        return this.asm(s);
      case 'empty':
        return { k: 'empty', pos };
      case 'if': {
        const cond = this.cond(s.cond);
        this.push();
        const then = this.stmt(s.then);
        this.pop();
        this.push();
        const els = s.else ? this.stmt(s.else) : null;
        this.pop();
        return { k: 'if', cond, then, else: els, pos };
      }
      case 'while': {
        const cond = this.cond(s.cond);
        return { k: 'while', cond, body: this.loopBody(s.body), pos };
      }
      case 'do': {
        const body = this.loopBody(s.body);
        return { k: 'do', body, cond: this.cond(s.cond), pos };
      }
      case 'for': {
        this.push();
        let init: TStmt | null = null;
        if (s.init) {
          if ((s.init as Decl).k === 'decl' || (s.init as Decl).k === 'static_assert') {
            const ds = this.decl(s.init as Decl, false);
            init = { k: 'block', items: ds, pos };
          } else init = { k: 'expr', e: this.expr(s.init as Expr), pos };
        }
        const cond = s.cond ? this.cond(s.cond) : null;
        const step = s.step ? this.expr(s.step) : null;
        const body = this.loopBody(s.body);
        this.pop();
        return { k: 'for', init, cond, step, body, pos };
      }
      case 'switch': {
        let e = this.value(s.e);
        if (!isInteger(e.type)) fail(s.e.pos, `statement requires expression of integer type ('${typeStr(e.type)}' invalid)`);
        e = this.convert(e, promote(e.type));
        const ctx: SwitchCtx = { cases: [], values: new Map(), hasDefault: false };
        fn.switches.push(ctx);
        fn.breakables++;
        const saved = fn.flatCases;
        fn.flatCases = new Set();
        // the case labels that keep the switch flat: at the top level of its body, possibly chained (case 1: case 2:)
        const top = s.body.k === 'block' ? s.body.items : [s.body];
        for (let it of top as Stmt[]) {
          while (it && (it.k === 'case' || it.k === 'default' || it.k === 'label')) {
            fn.flatCases.add(it);
            it = it.body;
          }
        }
        const sw = (e.type as CType);
        (ctx as SwitchCtx & { type?: CType }).type = sw;
        this.push();
        const body = this.stmt(s.body);
        this.pop();
        const flat = (ctx as SwitchCtx & { flat?: boolean }).flat !== false;
        fn.flatCases = saved;
        fn.breakables--;
        fn.switches.pop();
        if (!flat) fn.needsCfg = true;
        return { k: 'switch', e, body, cases: ctx.cases, flat, pos };
      }
      case 'case':
      case 'default': {
        const ctx = fn.switches[fn.switches.length - 1];
        if (!ctx) fail(pos, `'${s.k}' statement not in switch statement`);
        if (!fn.flatCases.has(s)) (ctx as SwitchCtx & { flat?: boolean }).flat = false;
        let label: CaseLabel;
        if (s.k === 'default') {
          if (ctx.hasDefault) fail(pos, 'multiple default labels in one switch');
          ctx.hasDefault = true;
          label = { id: this.caseIds++, lo: 0n, hi: 0n, isDefault: true };
        } else {
          const st = (ctx as SwitchCtx & { type?: CType }).type!;
          const lo = wrapInt(this.intConst(s.value), st);
          const hi = s.last ? wrapInt(this.intConst(s.last), st) : lo;
          for (let v = lo; v <= hi && v - lo < 100000n; v++) {
            const key = String(v);
            if (ctx.values.has(key)) fail(pos, `duplicate case value '${key}'`);
            ctx.values.set(key, pos);
          }
          label = { id: this.caseIds++, lo, hi, isDefault: false };
        }
        ctx.cases.push(label);
        return { k: 'case', label, body: this.stmt(s.body), pos };
      }
      case 'label': {
        if (fn.labels.has(s.name)) fail(pos, `redefinition of label '${s.name}'`);
        fn.labels.set(s.name, pos);
        return { k: 'label', name: s.name, body: this.stmt(s.body), pos };
      }
      case 'goto':
        fn.gotos.push({ name: s.name, pos });
        fn.needsCfg = true;
        return { k: 'goto', name: s.name, pos };
      case 'break':
        if (!fn.breakables) fail(pos, "'break' statement not in loop or switch statement");
        return { k: 'break', pos };
      case 'continue':
        if (!fn.loops) fail(pos, "'continue' statement not in loop statement");
        return { k: 'continue', pos };
      case 'return': {
        if (!s.e) {
          if (fn.ret.k !== 'void') this.warn(pos, `non-void function '${fn.sym.name}' should return a value`);
          // (C89 allows it, the value is then indeterminate: 0 here, as for falling off the end)
          if (isScalar(fn.ret)) return { k: 'return', e: this.zero(fn.ret, pos), pos };
          return { k: 'return', e: null, pos };
        }
        const e = this.value(s.e);
        if (fn.ret.k === 'void') {
          if (e.type.k !== 'void') this.warn(pos, `void function '${fn.sym.name}' should not return a value`);
          return { k: 'return', e: { k: 'cast', e, type: T.void, pos: e.pos }, pos };
        }
        if (fn.ret.k === 'struct' && !isComplex(fn.ret)) {
          if (e.type.k !== 'struct' || e.type.s !== fn.ret.s) fail(pos, `returning '${typeStr(e.type)}' from a function with incompatible result type '${typeStr(fn.ret)}'`);
          return { k: 'return', e, pos };
        }
        return { k: 'return', e: this.assignConv(e, fn.ret, pos, 'returning'), pos };
      }
    }
  }

  loopBody(s: Stmt): TStmt {
    const fn = this.fn!;
    fn.loops++;
    fn.breakables++;
    // a case label inside a loop inside a switch is not at the switch's top level
    const saved = fn.flatCases;
    fn.flatCases = new Set();
    this.push();
    const r = this.stmt(s);
    this.pop();
    fn.flatCases = saved;
    fn.loops--;
    fn.breakables--;
    return r;
  }

  // ------------------------------------------------------------------ expressions
  /** an expression as a value: lvalues are loaded, arrays and functions decay */
  value(e: Expr): TExpr {
    return this.rvalue(this.expr(e));
  }

  rvalue(t: TExpr): TExpr {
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
  }

  /**
   * A bit-field whose values all fit an int is read as an int, whatever its declared type (C11 6.3.1.1p2 for int and
   * unsigned bit-fields, GCC's rule for the others): `unsigned u:3` and `unsigned long long v:3` promote to int. The
   * type its value has (as an operand, and as the value of an assignment to it), or null for any other lvalue.
   */
  bitFieldPromotion(t: TExpr): CType | null {
    if (t.k === 'member' && t.field.bits && isInteger(t.type) && unqual(t.type) !== T.int && unqual(t.type) !== T.bool) {
      const w = t.field.bits.width;
      if (w < 32 || (w === 32 && intOf(t.type).signed)) return T.int;
    }
    return null;
  }

  /** convert a value to type `to` (a no-op when the types agree); the result is unqualified */
  convert(e: TExpr, to: CType): TExpr {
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
  }

  isNullConst(e: TExpr): boolean {
    let x = e;
    while (x.k === 'cast' && (x.type.k === 'ptr' && x.type.to.k === 'void')) x = x.e;
    if (!isInteger(x.type) && !(x.type.k === 'ptr' && x.type.to.k === 'void')) return false;
    const c = constValue(x);
    return !!c && c.k === 'int' && c.v === 0n;
  }

  /** the conversion "as if by assignment" (6.5.16.1), with the checks that matter */
  assignConv(e: TExpr, to: CType, pos: Pos, what: string): TExpr {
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
  }

  markAddr(e: TExpr): void {
    let x = e;
    while (x.k === 'member') x = x.e;
    if (x.k === 'var' && x.sym.kind === 'var') x.sym.addrTaken = true;
    if (x.k === 'var' && x.sym.kind === 'func') x.sym.tableRef = true;
  }

  intConst(e: Expr): bigint {
    const te = this.value(e);
    if (!isInteger(te.type)) fail(e.pos, 'integer constant expression must have integer type');
    const c = constValue(te);
    if (!c || c.k !== 'int') return fail(e.pos, 'expression is not an integer constant expression');
    return c.v;
  }

  expr(e: Expr): TExpr {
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
  }

  compoundLiteral(e: Expr & { k: 'compound' }, pos: Pos): TExpr {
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
  }

  /** p + i or p - i: i converted to a 32-bit int (ptrdiff_t), scaled by the element size in codegen */
  ptrAdd(p: TExpr, i: TExpr, neg: boolean, pos: Pos): TExpr {
    const pt = p.type as CType & { k: 'ptr' };
    if (pt.to.k === 'func') this.warn(pos, 'arithmetic on a pointer to a function type');
    const idx = this.convert(i, intOf(i.type).signed ? PTRDIFF_T : SIZE_T);
    if (runtimeSized(pt.to)) return { k: 'ptradd', p, i: idx, size: 0, neg, vsize: this.sizeExpr(pt.to, pos), type: p.type, pos };
    const size = pt.to.k === 'void' || pt.to.k === 'func' ? 1 : isComplete(pt.to) ? sizeOf(pt.to) : fail(pos, `arithmetic on a pointer to an incomplete type '${typeStr(pt.to)}'`);
    return { k: 'ptradd', p, i: idx, size, neg, type: p.type, pos };
  }

  /** the size in bytes of a type whose size may be known only at run time (a variable length array), as a size_t */
  sizeExpr(t: CType, pos: Pos): TExpr {
    if (!runtimeSized(t)) return { k: 'int', value: BigInt(sizeOf(t, pos)), type: SIZE_T, pos };
    const a = t as CType & { k: 'array' };
    const n: TExpr = a.vla ?? { k: 'int', value: BigInt(a.n ?? 0), type: SIZE_T, pos };
    return { k: 'bin', op: '*', l: n, r: this.sizeExpr(a.of, pos), type: SIZE_T, pos };
  }

  /**
   * + - * / == != with a complex operand (C11 6.3.1.8, Annex G.5): the parts' type is the common real type of the two
   * operands' real types. A real operand stays real (`x * z` multiplies both parts by x, as Annex G asks, instead of
   * computing with a zero imaginary part, which an infinity would turn into a NaN); a product or quotient of two
   * complex operands calls Annex G's algorithm
   */
  complexBinary(op: string, l: TExpr, r: TExpr, pos: Pos): TExpr {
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
  }

  binary(op: string, le: Expr, re: Expr, pos: Pos): TExpr {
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
  }

  checkModifiable(l: TExpr, pos: Pos): void {
    if (!isLvalue(l)) fail(pos, 'expression is not assignable');
    if (l.type.k === 'array') fail(pos, `array type '${typeStr(l.type)}' is not assignable`);
    if (l.type.k === 'func') fail(pos, 'function is not assignable');
    // a const object named directly, or a member of one reached with `.`
    let base = l;
    while (base.k === 'member') base = base.e;
    if (base.k === 'var' && base.sym.readonly)
      fail(pos, `cannot assign to variable '${base.sym.name}' with const-qualified type`);
  }

  assign(op: string, le: Expr, re: Expr, pos: Pos): TExpr {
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
  }

  incdec(l: TExpr, post: boolean, dir: number, pos: Pos): TExpr {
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
  }

  unary(op: string, ee: Expr, pos: Pos): TExpr {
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
  }

  conditional(e: Expr & { k: 'cond' }, pos: Pos): TExpr {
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
  }

  call(e: Expr & { k: 'call' }, pos: Pos): TExpr {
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
  }

  defaultPromote(v: TExpr): TExpr {
    if (v.type.k === 'float' && v.type.kind === 'float') return this.convert(v, T.double);
    if (isInteger(v.type)) return this.convert(v, promote(v.type));
    return v;
  }

  /** __builtin_{add,sub,mul}_overflow(_p): a op b exactly, stored (converted) through res; 1 when it did not fit */
  overflow(name: string, a: TExpr, b: TExpr, res0: TExpr | null, testType: CType | null, pos: Pos): TExpr {
    if (!isInteger(a.type) || !isInteger(b.type)) fail(pos, `operands of ${name} must be integers`);
    let res: TExpr, rt: CType;
    if (testType) {
      rt = testType;
      res = { k: 'cast', e: { k: 'int', value: 0n, type: T.int, pos }, type: VOIDP, pos };
    } else {
      res = res0!;
      if (res.type.k !== 'ptr') return fail(pos, `the third argument of ${name} must be a pointer to an integer`);
      rt = res.type.to;
    }
    if (!isInteger(rt) || (rt.k === 'int' && rt.kind === 'bool') || rt.k === 'enum') fail(pos, `the result of ${name} must be a (non-bool, non-enum) integer`);
    const op = name.includes('add') ? 0 : name.includes('sub') ? 1 : 2;
    const int = (v: number): TExpr => ({ k: 'int', value: BigInt(v), type: T.int, pos });
    const signed = (t: CType) => (intOf(t).signed ? 1 : 0);
    return this.libCall(
      '__ctk_overflow',
      [int(op), this.convert(a, T.ullong), int(signed(a.type)), this.convert(b, T.ullong), int(signed(b.type)), res, int(sizeOf(rt)), int(signed(rt))],
      pos,
      OVERFLOW_FN,
    );
  }

  builtin(name: string, args: Expr[], pos: Pos): TExpr | null {
    const n = (k: number) => {
      if (args.length !== k) fail(pos, `too ${args.length < k ? 'few' : 'many'} arguments to function call, expected ${k}, have ${args.length}`);
    };
    const val = (i: number, t: CType) => this.convert(this.value(args[i]), t);
    const mk = (b: string, as: TExpr[], type: CType): TExpr => ({ k: 'builtin', name: b, args: as, type, pos });
    // GCC's __sync builtins (musl's a_cas on wasm32): a module has one thread, so each is the plain operation, on an
    // integer or a pointer (a pointer is operated on as unsigned long); `_N` suffixes (`__sync_fetch_and_add_4`) too
    const sync = /^__sync_(val_compare_and_swap|bool_compare_and_swap|lock_test_and_set|lock_release|synchronize|fetch_and_(?:add|sub|or|and|xor|nand)|(?:add|sub|or|and|xor|nand)_and_fetch)(?:_[1248])?$/.exec(name);
    if (sync) {
      const what = sync[1];
      if (what === 'synchronize') {
        n(0);
        return { k: 'cast', e: { k: 'int', value: 0n, type: T.int, pos }, type: T.void, pos };
      }
      n(what === 'lock_release' ? 1 : what.endsWith('compare_and_swap') ? 3 : 2);
      const p = this.value(args[0]);
      const to = p.type.k === 'ptr' ? unqual(p.type.to) : null;
      if (!to || !(isInteger(to) || to.k === 'ptr')) return fail(pos, `the first argument of '${name}' must be a pointer to an integer or a pointer`);
      const t = to.k === 'ptr' ? T.ulong : to;
      const pp = to.k === 'ptr' ? this.convert(p, ptr(T.ulong)) : p;
      const back = (e: TExpr): TExpr => (to.k === 'ptr' ? this.convert(e, to) : e);
      if (what === 'lock_release') return mk('sync_release', [pp], T.void);
      if (what === 'val_compare_and_swap') return back(mk('sync_cas', [pp, val(1, t), val(2, t)], t));
      if (what === 'bool_compare_and_swap') return mk('sync_bool_cas', [pp, val(1, t), val(2, t)], T.int);
      if (what === 'lock_test_and_set') return back(mk('sync_fetch_xchg', [pp, val(1, t)], t));
      const [, fetchFirst, op] = /^(fetch_and_)?(\w+?)(?:_and_fetch)?$/.exec(what)!;
      return back(mk(fetchFirst ? `sync_fetch_${op}` : `sync_${op}_fetch`, [pp, val(1, t)], t));
    }
    switch (name) {
      case '__builtin_va_start': {
        if (!this.fn || !(this.fn.sym.type as CType & { k: 'func' }).variadic) fail(pos, "'va_start' used in function with fixed arguments");
        const ap = this.expr(args[0]);
        if (args[1]) this.expr(args[1]);
        return { k: 'va_start', ap, type: T.void, pos };
      }
      case '__builtin_va_end':
        n(1);
        return { k: 'cast', e: this.value(args[0]), type: T.void, pos };
      case '__builtin_va_copy':
        n(2);
        return { k: 'va_copy', d: this.expr(args[0]), s: this.value(args[1]), type: T.void, pos };
      case '__builtin_sqrt':
      case '__builtin_fabs':
      case '__builtin_floor':
      case '__builtin_ceil':
      case '__builtin_trunc':
      case '__builtin_nearbyint':
      case '__builtin_rint':
        n(1);
        return mk(name.slice(10), [val(0, T.double)], T.double);
      // long double is double
      case '__builtin_sqrtl':
      case '__builtin_fabsl':
      case '__builtin_floorl':
      case '__builtin_ceill':
      case '__builtin_truncl':
      case '__builtin_nearbyintl':
      case '__builtin_rintl':
        n(1);
        return mk(name.slice(10, -1), [val(0, T.double)], T.double);
      case '__builtin_sqrtf':
      case '__builtin_fabsf':
      case '__builtin_floorf':
      case '__builtin_ceilf':
      case '__builtin_truncf':
      case '__builtin_nearbyintf':
      case '__builtin_rintf':
        n(1);
        return mk(name.slice(10, -1), [val(0, T.float)], T.float);
      case '__builtin_copysign':
      case '__builtin_copysignl':
        n(2);
        return mk('copysign', [val(0, T.double), val(1, T.double)], T.double);
      case '__builtin_copysignf':
        n(2);
        return mk('copysign', [val(0, T.float), val(1, T.float)], T.float);
      case '__builtin_wasm_min_f32':
      case '__builtin_wasm_max_f32':
        // Wasm's min and max (IEEE 754-2019 minimum, maximum: NaN if either is NaN), not C's fmin and fmax
        n(2);
        return mk(name.slice(15, 18) === 'min' ? 'fmin' : 'fmax', [val(0, T.float), val(1, T.float)], T.float);
      case '__builtin_wasm_min_f64':
      case '__builtin_wasm_max_f64':
        n(2);
        return mk(name.slice(15, 18) === 'min' ? 'fmin' : 'fmax', [val(0, T.double), val(1, T.double)], T.double);
      case '__builtin_isfinite':
      case '__builtin_isnormal': {
        // type-generic: a float is not converted to double
        n(1);
        const v = this.value(args[0]);
        if (!isArith(v.type)) fail(pos, `argument of ${name} must be a floating type`);
        const f = v.type.k === 'float' && v.type.kind === 'float';
        return mk(name.slice(10) + (f ? 'f' : ''), [this.convert(v, f ? T.float : T.double)], T.int);
      }
      case '__builtin_fpclassify': {
        // (FP_NAN, FP_INFINITE, FP_NORMAL, FP_SUBNORMAL, FP_ZERO, x): the class's value
        n(6);
        const v = this.value(args[5]);
        if (!isArith(v.type)) fail(pos, `argument of ${name} must be a floating type`);
        const f = v.type.k === 'float' && v.type.kind === 'float';
        return mk(f ? 'fpclassifyf' : 'fpclassify', [...[0, 1, 2, 3, 4].map(i => val(i, T.int)), this.convert(v, f ? T.float : T.double)], T.int);
      }
      case '__builtin_isgreater':
      case '__builtin_isgreaterequal':
      case '__builtin_isless':
      case '__builtin_islessequal':
      case '__builtin_islessgreater':
      case '__builtin_isunordered': {
        // the comparisons that are quiet on NaN (in wasm every comparison is): in the arguments' common type
        n(2);
        const x = this.value(args[0]),
          y = this.value(args[1]);
        if (!isArith(x.type) || !isArith(y.type)) fail(pos, `arguments of ${name} must be floating types`);
        const ct = commonType(x.type, y.type);
        const ft = isFloat(ct) ? ct : T.double;
        return mk(name.slice(10), [this.convert(x, ft), this.convert(y, ft)], T.int);
      }
      case '__builtin_creal':
      case '__builtin_crealf':
      case '__builtin_creall':
      case '__builtin_cimag':
      case '__builtin_cimagf':
      case '__builtin_cimagl': {
        // the part of the argument converted to the builtin's complex type (as calling creal would)
        n(1);
        const pt = name.endsWith('f') ? T.float : name.endsWith('l') ? T.ldouble : T.double;
        const z = this.convert(this.value(args[0]), complexOf(pt));
        return { k: 'cplx', op: name.includes('real') ? 'real' : 'imag', args: [z], type: pt, pos };
      }
      case '__builtin_complex': {
        // GCC's: a complex value from two parts of one floating type
        n(2);
        const re = this.value(args[0]),
          im = this.value(args[1]);
        if (!isFloat(re.type) || unqual(re.type) !== unqual(im.type)) fail(pos, '__builtin_complex needs two arguments of the same floating type');
        return { k: 'cplx', op: 'make', args: [re, im], type: complexOf(unqual(re.type)), pos };
      }
      case '__builtin_flt_rounds':
        // FLT_ROUNDS: WebAssembly rounds to nearest, and has no other mode
        n(0);
        return { k: 'int', value: 1n, type: T.int, pos };
      case '__builtin_assume':
        // a fact for the optimizer, not evaluated (clang)
        n(1);
        this.value(args[0]);
        return { k: 'cast', e: { k: 'int', value: 0n, type: T.int, pos }, type: T.void, pos };
      case '__builtin_fmin':
      case '__builtin_fmax':
        n(2);
        return mk(name.slice(10), [val(0, T.double), val(1, T.double)], T.double);
      case '__builtin_clz':
      case '__builtin_ctz':
      case '__builtin_popcount':
        n(1);
        return mk(name.slice(10), [val(0, T.uint)], T.int);
      case '__builtin_clzl':
      case '__builtin_ctzl':
      case '__builtin_popcountl':
        n(1);
        return mk(name.slice(10, -1), [val(0, T.ulong)], T.int);
      case '__builtin_clzll':
      case '__builtin_ctzll':
      case '__builtin_popcountll':
        n(1);
        return mk(name.slice(10, -2) + '64', [val(0, T.ullong)], T.int);
      case '__builtin_bswap16':
        n(1);
        return mk('bswap16', [val(0, T.ushort)], T.ushort);
      case '__builtin_bswap32':
        n(1);
        return mk('bswap32', [val(0, T.uint)], T.uint);
      case '__builtin_bswap64':
        n(1);
        return mk('bswap64', [val(0, T.ullong)], T.ullong);
      case '__builtin_expect':
        n(2);
        this.value(args[1]);
        return this.value(args[0]);
      case '__builtin_assume_aligned':
        return this.value(args[0]);
      case '__builtin_unreachable':
      case '__builtin_trap':
        n(0);
        return mk('trap', [], T.void);
      case '__builtin_setjmp': {
        // setjmp.h's setjmp (and GCC's builtin, whose buffer of 5 words holds ctk-c's jmp_buf): codegen makes its
        // statement's rest a landing site of the basic-block scheme, so the function uses that scheme
        n(1);
        if (!this.fn) return fail(pos, 'setjmp outside a function');
        const env = this.value(args[0]);
        if (env.type.k !== 'ptr') fail(pos, `the argument of setjmp must be a jmp_buf (a pointer), not '${typeStr(env.type)}'`);
        this.fn.needsCfg = true;
        return mk('setjmp', [this.convert(env, VOIDP)], T.int);
      }
      case '__builtin_longjmp': {
        // the library's longjmp, and GCC's builtin (whose value must be 1; any value is taken here)
        n(2);
        const env = this.value(args[0]);
        if (env.type.k !== 'ptr') fail(pos, `the first argument of longjmp must be a jmp_buf (a pointer), not '${typeStr(env.type)}'`);
        return mk('longjmp', [this.convert(env, VOIDP), val(1, T.int)], T.void);
      }
      case '__builtin_abort':
        n(0);
        return this.opts.hosted ? this.libCall('abort', [], pos) : mk('trap', [], T.void);
      case '__builtin_prefetch':
        // (address, rw, locality): the address is evaluated, nothing is fetched
        if (args.length < 1 || args.length > 3) fail(pos, `__builtin_prefetch takes 1 to 3 arguments, have ${args.length}`);
        for (const a of args.slice(1)) if (!constValue(this.value(a))) fail(a.pos ?? pos, 'the arguments of __builtin_prefetch after the first must be constants');
        return { k: 'cast', e: this.value(args[0]), type: T.void, pos };
      case '__builtin_ffs':
      case '__builtin_ffsl':
        n(1);
        return mk('ffs', [val(0, T.int)], T.int);
      case '__builtin_ffsll':
        n(1);
        return mk('ffs64', [val(0, T.llong)], T.int);
      case '__builtin_parity':
      case '__builtin_parityl':
        n(1);
        return mk('parity', [val(0, T.uint)], T.int);
      case '__builtin_parityll':
        n(1);
        return mk('parity64', [val(0, T.ullong)], T.int);
      case '__builtin_clrsb':
      case '__builtin_clrsbl':
        n(1);
        return mk('clrsb', [val(0, T.int)], T.int);
      case '__builtin_clrsbll':
        n(1);
        return mk('clrsb64', [val(0, T.llong)], T.int);
      case '__builtin_signbit':
      case '__builtin_signbitf':
      case '__builtin_signbitl':
      case '__builtin_isinf':
      case '__builtin_isinff':
      case '__builtin_isinfl':
      case '__builtin_isnan':
      case '__builtin_isnanf':
      case '__builtin_isnanl': {
        // type-generic (as GCC's): a float argument is not converted to double
        n(1);
        const v = this.value(args[0]);
        if (!isArith(v.type)) fail(pos, `argument of ${name} must be a floating type`);
        const f = v.type.k === 'float' && v.type.kind === 'float';
        const op = /^(signbit|isinf|isnan)/.exec(name.slice(10))![1];
        return mk(f ? `${op}f` : op, [this.convert(v, f ? T.float : T.double)], T.int);
      }
      case '__builtin_alloca':
        n(1);
        return mk('alloca', [val(0, SIZE_T)], VOIDP);
      case '__builtin_frame_address': {
        // level 0 only: the function's place on the shadow stack (the stack pointer, which its frame and its allocas
        // are below). QuickJS compares it with a limit to stop deep recursion (CONFIG_STACK_CHECK)
        n(1);
        const c = constValue(this.value(args[0]));
        if (!c || c.k !== 'int' || c.v !== 0n) fail(args[0].pos ?? pos, '__builtin_frame_address supports only level 0');
        return mk('frame_address', [], VOIDP);
      }
      case '__builtin_classify_type': {
        // GCC's type classes (typeclass.h) of the argument's type, after array and function decay; not evaluated
        n(1);
        const t = this.value(args[0]).type;
        const cls =
          t.k === 'void' ? 0 : t.k === 'enum' ? 3 : t.k === 'int' ? (t.kind === 'bool' ? 4 : 1) : t.k === 'ptr' ? 5 : t.k === 'float' ? 8
          : isComplex(t) ? 9 : t.k === 'struct' ? (t.s.union ? 13 : 12) : -1;
        return { k: 'int', value: BigInt(cls), type: T.int, pos };
      }
      case '__builtin_choose_expr': {
        n(3);
        const c = constValue(this.value(args[0]));
        if (!c || c.k !== 'int') return fail(pos, '__builtin_choose_expr needs an integer constant expression as its first argument');
        return this.expr(args[c.v !== 0n ? 1 : 2]);
      }
      case '__builtin_sadd_overflow':
      case '__builtin_saddl_overflow':
      case '__builtin_saddll_overflow':
      case '__builtin_uadd_overflow':
      case '__builtin_uaddl_overflow':
      case '__builtin_uaddll_overflow':
      case '__builtin_ssub_overflow':
      case '__builtin_ssubl_overflow':
      case '__builtin_ssubll_overflow':
      case '__builtin_usub_overflow':
      case '__builtin_usubl_overflow':
      case '__builtin_usubll_overflow':
      case '__builtin_smul_overflow':
      case '__builtin_smull_overflow':
      case '__builtin_smulll_overflow':
      case '__builtin_umul_overflow':
      case '__builtin_umull_overflow':
      case '__builtin_umulll_overflow': {
        // the typed forms: their operands converted to the type their name says, then the generic builtin
        n(3);
        const m = /^__builtin_([su])(add|sub|mul)(l{0,2})_overflow$/.exec(name)!;
        const ty = m[3] === '' ? (m[1] === 's' ? 'int' : 'uint') : m[3] === 'l' ? (m[1] === 's' ? 'long' : 'ulong') : m[1] === 's' ? 'llong' : 'ullong';
        const t = (T as unknown as Record<string, CType>)[ty];
        return this.overflow(name, this.convert(this.value(args[0]), t), this.convert(this.value(args[1]), t), this.value(args[2]), null, pos);
      }
      case '__builtin_add_overflow':
      case '__builtin_sub_overflow':
      case '__builtin_mul_overflow':
      case '__builtin_add_overflow_p':
      case '__builtin_sub_overflow_p':
      case '__builtin_mul_overflow_p': {
        // the exact result of a op b, stored (converted) through the third argument; 1 when it did not fit. The _p
        // forms only test, with the third argument's type. A library helper does the arithmetic (128-bit for mul).
        n(3);
        const testOnly = name.endsWith('_p');
        return this.overflow(name, this.value(args[0]), this.value(args[1]), testOnly ? null : this.value(args[2]), testOnly ? this.value(args[2]).type : null, pos);
      }
      case '__builtin_inf':
      case '__builtin_huge_val':
      case '__builtin_infl':
      case '__builtin_huge_vall':
        return { k: 'float', value: Infinity, type: T.double, pos };
      case '__builtin_inff':
      case '__builtin_huge_valf':
        return { k: 'float', value: Infinity, type: T.float, pos };
      case '__builtin_nan':
      case '__builtin_nanl':
        return { k: 'float', value: quietNaN(false), type: T.double, pos };
      case '__builtin_nanf':
        return { k: 'float', value: quietNaN(false), type: T.float, pos };
      case '__builtin_memcpy':
      case '__builtin_memmove':
      case '__builtin_memset': {
        n(3);
        const vp = ptr(T.void);
        const as = [val(0, vp), name === '__builtin_memset' ? val(1, T.int) : val(1, vp), val(2, SIZE_T)];
        return mk(name.slice(10), as, vp);
      }
      case '__builtin_wasm_memory_size': {
        n(1);
        const c = constValue(this.value(args[0]));
        if (!c || c.k !== 'int' || c.v !== 0n) fail(pos, 'the memory index of __builtin_wasm_memory_size must be 0');
        return mk('memory.size', [], SIZE_T);
      }
      case '__builtin_wasm_memory_grow': {
        n(2);
        const c = constValue(this.value(args[0]));
        if (!c || c.k !== 'int' || c.v !== 0n) fail(pos, 'the memory index of __builtin_wasm_memory_grow must be 0');
        return mk('memory.grow', [val(1, SIZE_T)], SIZE_T);
      }
      case '__builtin_constant_p': {
        // a constant value, or a string literal's address; not the address of an object (GCC: known at link time)
        n(1);
        const c = constValue(this.value(args[0]));
        return { k: 'int', value: c && (c.k !== 'addr' || (c.str && !c.sym)) ? 1n : 0n, type: T.int, pos };
      }
      case '__builtin_types_compatible_p':
        return null;
    }
    const lib = name.startsWith('__builtin_') ? name.slice(10) : '';
    if (Object.hasOwn(LIB_BUILTINS, lib)) {
      const s = this.lookup(lib);
      if (s && s.kind !== 'func') fail(pos, `${name} calls the library function '${lib}', which is declared here as something else`);
      if (!s) this.declareFunc(lib, LIB_BUILTINS[lib], pos, false, []);
      return this.call({ k: 'call', f: { k: 'ident', name: lib, pos }, args, pos }, pos);
    }
    return null;
  }

  /** a call of a library function with typed arguments (declared with `type` when the program has not declared it) */
  libCall(name: string, args: TExpr[], pos: Pos, type: CType & { k: 'func' } = LIB_BUILTINS[name]): TExpr {
    let s = this.lookup(name);
    if (s && s.kind !== 'func') fail(pos, `'${name}' is needed as a library function but is declared as something else`);
    if (!s) s = this.declareFunc(name, type, pos, false, []);
    const ft = s.type as CType & { k: 'func' };
    const f: TExpr = { k: 'decay', e: { k: 'var', sym: s, type: s.type, pos }, type: ptr(s.type), pos };
    const as = args.map((a, i) => (ft.proto && i < ft.params.length ? this.convert(a, ft.params[i]) : this.defaultPromote(a)));
    return { k: 'call', f, args: as, ft, sym: s, type: ft.ret, pos };
  }

}

/**
 * a static initializer with the compound literals that initialize aggregates inlined: `{ (struct s){1, 2} }` at file
 * scope is the items of the compound literal at the member's offset (GNU and clang accept it; it is a constant)
 */
function flattenStatic(items: InitItem[]): InitItem[] {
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

// ------------------------------------------------------------------ constant evaluation
/**
 * an integer as the nearest float (ties to even), rounded once, as f32.convert_i64 does: through a double first, an
 * integer beyond 2^53 would be rounded twice
 */
function bigToF32(v: bigint): number {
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

export function isLvalue(e: TExpr): boolean {
  return e.k === 'var' || e.k === 'deref' || e.k === 'member' || e.k === 'str' || e.k === 'compound';
}

const isInt = (t: CType): t is CType & { k: 'int' } => t.k === 'int';

function adjustParam(t: CType): CType {
  if (t.k === 'array') return ptr(t.of);
  if (t.k === 'func') return ptr(t);
  return t;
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

export { CError };
