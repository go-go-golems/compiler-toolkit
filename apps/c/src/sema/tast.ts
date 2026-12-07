// tast.ts — the typed AST, sema's output and the lowering's input. Every expression has a C type; lvalues (`var`,
// `deref`, `member`, `str`, `compound`) are distinct from values, and the conversion between them is explicit (`rval`
// loads, `decay` turns an array or a function into a pointer, `addr` takes an address); every implicit conversion is a
// `cast`. Symbols carry what the lowering fills in later (`cg`); `newSym` makes them. `walk` visits the expressions of
// a tree.

import type { Pos } from '../diag.ts';
import type { CType, Field } from './types.ts';

export interface FnAttrs {
  exportName: string | null;
  importModule: string | null;
  importName: string | null;
  visibility: string | null;
  /** noinline or noipa: the optimizer copies no call of it into its caller (mid's inliner, meta.noinline) */
  noinline: boolean;
  /** always_inline: the optimizer copies every call of it into its caller, whatever its size (meta.alwaysInline) */
  alwaysInline: boolean;
  /**
   * __attribute__((weak)): a definition that a strong one elsewhere replaces (musl's `weak_alias` defaults), or a
   * declaration whose symbol may stay undefined (its address is then null); and the C library's archive does not take a
   * member to define a weak reference
   */
  weak: boolean;
  /** __attribute__((alias("target"))): this definition is another name of `target`, defined in the same unit */
  alias: string | null;
  /** __attribute__((constructor(N))): __wasm_call_ctors calls it before main, by priority (N, default 65535) */
  ctor: number | null;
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
  /** the definition an alias names (attrs.alias), resolved at the end of its unit */
  aliasOf?: Sym;
  /** codegen's per-symbol data (an address, a wasm local index, a frame offset, a function index) */
  cg: unknown;
}

/** the number of symbols made so far: each symbol's id, and the suffix of hidden objects' names (`__vla3`) */
export let symIds = 0;
const noAttrs = (): FnAttrs => ({ exportName: null, importModule: null, importName: null, visibility: null, noinline: false, alwaysInline: false, weak: false, alias: null, ctor: null });

/** a new symbol (sema makes every one), with the next id */
export function newSym(name: string, kind: Sym['kind'], type: CType, pos: Pos, storage: Sym['storage'], linkage: Sym['linkage']): Sym {
  return {
    id: symIds++, name, kind, type, pos, storage, linkage, defined: false, init: null, addrTaken: false, align: 0,
    value: 0n, attrs: noAttrs(), tableRef: false, readonly: false, cg: null,
  };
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
  /** `vsize`: the element's size when it is known only at run time (a pointer to a variable length array) */
  | { k: 'ptradd'; p: TExpr; i: TExpr; size: number; neg: boolean; vsize?: TExpr }
  | { k: 'ptrdiff'; l: TExpr; r: TExpr; size: number; vsize?: TExpr }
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
  /**
   * complex arithmetic (lower.ts): `make` (re, im) a complex value; `real`, `imag` a part; `conv` a complex value in
   * another complex type; `add`, `sub`, `mul`, `div` of two operands of which one at least is complex (the other one
   * real, of the complex's part type); `neg`, `conj`; `eq`, `ne` (int). A complex product or quotient of two complex
   * operands calls `helper` (__mulsc3, __muldc3, __divsc3, __divdc3: C11 Annex G's algorithms, in ctk-c's runtime)
   */
  | { k: 'cplx'; op: CplxOp; args: TExpr[]; helper?: Sym }
  | { k: 'stmtexpr'; body: TStmt[]; last: TExpr | null }
);

export type CplxOp = 'make' | 'real' | 'imag' | 'conv' | 'add' | 'sub' | 'mul' | 'div' | 'neg' | 'conj' | 'eq' | 'ne';

export interface CaseLabel {
  id: number;
  lo: bigint;
  hi: bigint;
  isDefault: boolean;
}

export type TStmt = { pos: Pos } & (
  | { k: 'block'; items: TStmt[] }
  | { k: 'expr'; e: TExpr }
  /** `vlaSize`: a variable length array's size in bytes, allocated on the stack where the declaration is reached */
  | { k: 'decl'; sym: Sym; init: InitItem[] | null; vlaSize?: TExpr }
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

// ------------------------------------------------------------------ walking the typed AST
/** the keys of a typed node that are not its children (types, positions, symbols, literals, labels) */
export const SKIP = new Set(['type', 'pos', 'sym', 'lit', 'field', 'label', 'ft', 'cases', 'helper']);
/** visit every expression node under x (statements, expressions, initializer items); f returns false to skip a node's children */
export function walk(x: unknown, f: (e: TExpr) => boolean | void): void {
  if (!x || typeof x !== 'object') return;
  if (Array.isArray(x)) {
    for (const y of x) walk(y, f);
    return;
  }
  const o = x as Record<string, unknown>;
  if (typeof o.k === 'string' && 'type' in o && 'pos' in o && f(o as unknown as TExpr) === false) return;
  for (const k of Object.keys(o)) if (!SKIP.has(k)) walk(o[k], f);
}
