// tast.ts — the typed AST, sema's output and codegen's input. Every expression has a C type; lvalues (`var`, `deref`,
// `member`, `str`, `compound`) are distinct from values, and the conversion between them is explicit (`rval` loads,
// `decay` turns an array or a function into a pointer, `addr` takes an address); every implicit conversion is a `cast`.
// Symbols carry what codegen fills in later (`cg`).

import type { Pos } from './diag.ts';
import type { CType, Field } from './types.ts';

export interface FnAttrs {
  exportName: string | null;
  importModule: string | null;
  importName: string | null;
  visibility: string | null;
  /** noinline or noipa: the optimizer copies no call of it into its caller (mid's inliner, meta.noinline) */
  noinline: boolean;
}

export interface Sym {
  id: number;
  name: string;
  kind: 'var' | 'func' | 'enumconst' | 'typedef';
  type: CType;
  pos: Pos;
  /** variables: where they live */
  storage: 'global' | 'local' | 'param';
  linkage: 'external' | 'internal' | 'none';
  /** a global variable or function with a definition (a body, an initializer, or a tentative definition) */
  defined: boolean;
  /** a global variable's flattened initializer */
  init: InitItem[] | null;
  /** a local whose address is taken, or that is an aggregate: it lives in the frame */
  addrTaken: boolean;
  /** _Alignas or aligned(n), else 0 */
  align: number;
  /** enum constants */
  value: bigint;
  attrs: FnAttrs;
  /** a function referenced other than by a direct call: it needs a table slot */
  tableRef: boolean;
  /**
   * the object itself is const-qualified (`const int c`, `int *const p`, a const typedef): qualifiers are not part of
   * CType, so this is the one place constness is kept, for the check that such an object is not assigned
   */
  readonly: boolean;
  /**
   * variables and typedefs (C3): the declared type has a qualifier below its top level (`const char *p`), which CType
   * does not keep either (sema.ts innerQuals); undefined when not known (then _Generic refuses to select on it)
   */
  innerQuals?: boolean;
  /** typedefs (C3): the type is qualified at its top level (const, volatile, restrict or _Atomic) */
  topQuals?: boolean;
  /**
   * a function defined old-style (K&R): its type lists the parameters' promoted types, as callers pass them, but calls
   * are not checked against it (C11 6.5.2.2p6: the arguments are promoted, not converted as for a prototype)
   */
  oldStyle?: boolean;
  /** codegen's per-symbol data (an address, a wasm local index, a frame offset, a function index) */
  cg: unknown;
}

export interface StrLit {
  units: number[];
  /** bytes per unit: 1 (char), 2 (char16_t), 4 (wchar_t, char32_t) */
  size: 1 | 2 | 4;
  id: number;
}

/** one scalar (or string, or struct copy) of an initializer, at a byte offset in the object */
export interface InitItem {
  offset: number;
  type: CType;
  e: TExpr;
  bits: Field['bits'];
}

export type TExpr = { type: CType; pos: Pos } & (
  | { k: 'int'; value: bigint }
  | { k: 'float'; value: number }
  | { k: 'str'; lit: StrLit }
  | { k: 'var'; sym: Sym }
  | { k: 'deref'; e: TExpr }
  | { k: 'member'; e: TExpr; field: Field; offset: number }
  | { k: 'rval'; e: TExpr }
  | { k: 'decay'; e: TExpr }
  | { k: 'addr'; e: TExpr }
  | { k: 'cast'; e: TExpr }
  | { k: 'bin'; op: string; l: TExpr; r: TExpr }
  | { k: 'ptradd'; p: TExpr; i: TExpr; size: number; neg: boolean }
  | { k: 'ptrdiff'; l: TExpr; r: TExpr; size: number }
  | { k: 'logic'; op: '&&' | '||'; l: TExpr; r: TExpr }
  | { k: 'not'; e: TExpr }
  | { k: 'unop'; op: '-' | '~'; e: TExpr }
  /** omitted: GNU `c ?: b`, where a is c converted to the result type; codegen evaluates c once for both */
  | { k: 'cond'; c: TExpr; a: TExpr; b: TExpr; omitted: boolean }
  | { k: 'assign'; l: TExpr; r: TExpr }
  | { k: 'opassign'; op: string; l: TExpr; r: TExpr; ct: CType; size: number }
  | { k: 'incdec'; l: TExpr; post: boolean; delta: number }
  | { k: 'call'; f: TExpr; args: TExpr[]; ft: CType & { k: 'func' }; sym: Sym | null }
  | { k: 'comma'; l: TExpr; r: TExpr }
  | { k: 'compound'; sym: Sym; init: InitItem[] }
  | { k: 'va_start'; ap: TExpr }
  /** `of` is the type named in va_arg: `type` too, except where sema made the node a struct's address (a member of it) */
  | { k: 'va_arg'; ap: TExpr; of: CType }
  | { k: 'va_copy'; d: TExpr; s: TExpr }
  | { k: 'builtin'; name: string; args: TExpr[] }
  | { k: 'stmtexpr'; body: TStmt[]; last: TExpr | null }
);

export interface CaseLabel {
  id: number;
  lo: bigint;
  hi: bigint;
  isDefault: boolean;
}

export type TStmt = { pos: Pos } & (
  | { k: 'block'; items: TStmt[] }
  | { k: 'expr'; e: TExpr }
  | { k: 'decl'; sym: Sym; init: InitItem[] | null }
  | { k: 'if'; cond: TExpr; then: TStmt; else: TStmt | null }
  | { k: 'while'; cond: TExpr; body: TStmt }
  | { k: 'do'; body: TStmt; cond: TExpr }
  | { k: 'for'; init: TStmt | null; cond: TExpr | null; step: TExpr | null; body: TStmt }
  | { k: 'switch'; e: TExpr; body: TStmt; cases: CaseLabel[]; flat: boolean }
  | { k: 'case'; label: CaseLabel; body: TStmt }
  | { k: 'label'; name: string; body: TStmt }
  | { k: 'goto'; name: string }
  | { k: 'break' }
  | { k: 'continue' }
  | { k: 'return'; e: TExpr | null }
  | { k: 'empty' }
);

export interface TFunc {
  sym: Sym;
  params: Sym[];
  body: TStmt & { k: 'block' };
  /** every local of the function, parameters excluded */
  locals: Sym[];
  /** the function needs the basic-block scheme: it has a goto, or a switch whose cases are not at its top level */
  needsCfg: boolean;
}

export interface TUnit {
  /** global variables (file scope, static locals, file-scope compound literals), in definition order */
  globals: Sym[];
  /** every function symbol, defined or only declared, in order of first declaration */
  funcSyms: Sym[];
  funcs: TFunc[];
  strings: StrLit[];
  warnings: string[];
}
