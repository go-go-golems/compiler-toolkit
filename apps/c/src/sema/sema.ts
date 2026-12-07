// sema.ts — semantic analysis: the AST to the typed AST (tast.ts). One walk, in order, with scopes for ordinary
// identifiers and for tags. It resolves names to symbols, turns syntactic types into semantic ones (types.ts) and lays
// out structs, types every expression and makes every implicit conversion explicit (integer promotions, the usual
// arithmetic conversions, assignment conversions, decay), evaluates constant expressions (const.ts), flattens
// initializers into (offset, type, expression) items, and records what the lowering needs to choose storage and
// control flow: which locals have their address taken, and which functions need the basic-block scheme (goto, or a
// switch with nested cases).
//
// The walk is one class, `Sema`, whose methods call each other through `this`. This file holds the class itself (its
// state, `run`, the scopes) and `analyze`; its other methods are in the modules beside it, one per part of the
// language, each an object of methods that is attached to the class at the end of this file:
//
//   decl.ts      declarations, and types from their syntax
//   init.ts      initializers, string literals, compound literals
//   stmt.ts      statements
//   expr.ts      expressions and their conversions
//   builtins.ts  GCC's builtins and the library functions they stand for
//
// A module of methods imports the class only as a type: there is no import cycle at run time.

import { fail } from '../diag.ts';
import type { Pos } from '../diag.ts';
import type { External, Stmt } from '../front/ast.ts';
import { T, arrayOf, compatible, isComplete, ptr, typeStr } from './types.ts';
import type { CType } from './types.ts';
import type { CaseLabel, StrLit, Sym, TStmt, TUnit } from './tast.ts';
import { newSym } from './tast.ts';
import { declMethods } from './decl.ts';
import { initMethods } from './init.ts';
import { stmtMethods } from './stmt.ts';
import { exprMethods } from './expr.ts';
import { builtinMethods } from './builtins.ts';

/** the methods of an object of methods, as the class has them */
type Methods<T> = { [K in keyof T]: OmitThisParameter<T[K]> };

export interface SwitchCtx {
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

export class Sema {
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

  declareLocal(s: Sym): void {
    const scope = this.scopes[this.scopes.length - 1];
    const old = scope.get(s.name);
    if (old && !(old.kind === 'typedef' && s.kind === 'typedef' && compatible(old.type, s.type)))
      fail(s.pos, `redefinition of '${s.name}'`);
    scope.set(s.name, s);
  }
}

// the methods in this directory's other modules (each object's methods are Sema's, `this` typed)
export interface Sema extends
  Methods<typeof declMethods>, Methods<typeof initMethods>, Methods<typeof stmtMethods>, Methods<typeof exprMethods>,
  Methods<typeof builtinMethods>
{}
Object.assign(Sema.prototype, declMethods, initMethods, stmtMethods, exprMethods, builtinMethods);
