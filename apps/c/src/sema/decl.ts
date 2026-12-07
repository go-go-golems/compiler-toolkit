// decl.ts — Sema's declarations (a part of the `Sema` class, attached in sema.ts): types from syntax (specifiers,
// declarators with their pointer, array and function parts, struct and union layout, enums, the mode, aligned and
// _Alignas attributes, the qualifiers CType does not keep) and declarations (variables, functions and typedefs at file
// and block scope, their attributes and linkage, function definitions with their parameters and labels). A
// declaration's initializer is flattened by init.ts; a function's body is walked by stmt.ts.

import { fail } from '../diag.ts';
import type { Pos } from '../diag.ts';
import type {
  Attr, Decl, DeclPart, DeclSpec, Declarator, Expr, FuncDef, Quals, TypeName, TypeSpec,
} from '../front/ast.ts';
import {
  SIZE_T, T, alignOf, arrayOf, complexOf, runtimeSized, vlaOf, compatible, composite, isComplete, isFunc, isInteger,
  isVoid, layout, newEnum, newStruct, promote, ptr, qualify, typeStr, isInt,
} from './types.ts';
import type { CType, EnumInfo, MemberIn } from './types.ts';
import type { InitItem, Sym, TExpr, TStmt } from './tast.ts';
import { newSym, symIds } from './tast.ts';
import { constValue } from './const.ts';
import type { Sema } from './sema.ts';
import { flattenStatic } from './init.ts';

export const declMethods = {
  // ------------------------------------------------------------------ types from syntax
  /** GCC's mode attribute on an integer or enum type: the integer type of that width and the same signedness (QI 8
   *  bits, HI 16, SI 32, DI 64, byte, word and pointer as on wasm32); other modes, and other types, are refused */
  withMode(this: Sema, t: CType, attrs: Attr[]): CType {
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
  },

  baseType(this: Sema, spec: DeclSpec): CType {
    return qualify(this.withMode(this.baseType0(spec), spec.attrs), spec.quals);
  },

  baseType0(this: Sema, spec: DeclSpec): CType {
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
  },

  structType(this: Sema, ts: TypeSpec & { k: 'struct' }): CType {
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
  },

  enumType(this: Sema, ts: TypeSpec & { k: 'enum' }): CType {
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
  },

  alignSpec(this: Sema, spec: DeclSpec): number {
    let a = this.attrAlign(spec.attrs);
    for (const x of spec.align) {
      const v = 'spec' in x ? alignOf(this.typeName(x as TypeName)) : Number(this.intConst(x as Expr));
      if (v && (v & (v - 1)) !== 0) fail(spec.pos, 'requested alignment is not a power of 2');
      a = Math.max(a, v);
    }
    return a;
  },

  attrAlign(this: Sema, attrs: Attr[]): number {
    let a = 0;
    for (const at of attrs)
      if (at.name === 'aligned') a = Math.max(a, at.args.length ? Number(this.intConst(at.args[0] as Expr)) : 16);
    return a;
  },

  /** whether a declarator declares a const object: its outermost derivation that is not an array decides */
  /**
   * C3: does a written type have a qualifier below its top level (`const char *`, `int *const *`), directly or
   * through a typedef? CType keeps no qualifiers, so such a type cannot be told from the unqualified one where C
   * distinguishes them (_Generic, __builtin_types_compatible_p). An array's qualifiers are its element's; the
   * parameters of a function type are not looked at (a typedef or variable that is not known counts as qualified).
   */
  innerQuals(this: Sema, spec: DeclSpec, d: Declarator): boolean {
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
  },

  /** C3: is a written type qualified at its top level (an array: its element)? */
  topQualified(this: Sema, spec: DeclSpec, d: Declarator): boolean {
    const any = (q: Quals) => q.const || q.volatile || q.restrict || q.atomic;
    for (const p of d.parts) {
      if (p.k === 'ptr') return any(p.quals);
      if (p.k === 'func') return false;
    }
    if (any(spec.quals)) return true;
    const td = spec.type.k === 'typedef' ? this.lookup(spec.type.name) : undefined;
    return !!td && (td.readonly || td.topQuals === true);
  },

  /**
   * C3: are the qualifiers below the top level of an expression's type known to be none? A variable declared without
   * them (an array: and without element qualifiers, which its conversion to a pointer puts below the top), a cast to a
   * type without them, a string literal; anything else is not known.
   */
  qualsKnown(this: Sema, e: Expr): boolean {
    if (e.k === 'str') return true;
    if (e.k === 'cast') return !this.innerQuals(e.type.spec, e.type.decl);
    if (e.k === 'ident') {
      const s = this.lookup(e.name);
      return !!s && s.kind === 'var' && s.innerQuals === false && !(s.type.k === 'array' && s.readonly);
    }
    return false;
  },

  topConst(this: Sema, spec: DeclSpec, d: Declarator): boolean {
    for (const p of d.parts) {
      if (p.k === 'ptr') return p.quals.const;
      if (p.k === 'func') return false;
    }
    if (spec.quals.const) return true;
    if (spec.type.k === 'typedef') return this.lookup(spec.type.name)?.readonly ?? false;
    return false;
  },

  /** apply a declarator's derivations to a base type */
  declType(this: Sema, base: CType, d: Declarator): CType {
    let t = this.withMode(base, d.attrs ?? []);
    for (let k = d.parts.length - 1; k >= 0; k--) t = this.derive(d.parts[k], t, d);
    return t;
  },

  derive(this: Sema, p: DeclPart, t: CType, d: Declarator): CType {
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
  },

  typeName(this: Sema, tn: TypeName): CType {
    return this.declType(this.baseType(tn.spec), tn.decl);
  },

  // ------------------------------------------------------------------ declarations
  decl(this: Sema, d: Decl, fileScope: boolean): TStmt[] {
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
  },

  declareFunc(this: Sema, name: string, type: CType, pos: Pos, isStatic: boolean, attrs: Attr[]): Sym {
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
  },

  /** the attributes of a function or a global variable that the linker and the start-up code read */
  symAttrs(this: Sema, s: Sym, attrs: Attr[], pos: Pos): void {
    for (const a of attrs) {
      const str = typeof a.args[0] === 'string' ? (a.args[0] as string) : null;
      if (a.name === 'visibility') s.attrs.visibility = str;
      else if (a.name === 'export_name') s.attrs.exportName = str;
      else if (a.name === 'import_module') s.attrs.importModule = str;
      else if (a.name === 'import_name') s.attrs.importName = str;
      else if (a.name === 'noinline' || a.name === 'noipa') s.attrs.noinline = true;
      else if (a.name === 'always_inline') s.attrs.alwaysInline = true;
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
  },

  declareVar(this: Sema, name: string, type: CType, pos: Pos, spec: DeclSpec, fileScope: boolean, hasInit: boolean): Sym {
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
  },

  funcDef(this: Sema, f: FuncDef): void {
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
  },
};

function adjustParam(t: CType): CType {
  if (t.k === 'array') return ptr(t.of);
  if (t.k === 'func') return ptr(t);
  return t;
}
