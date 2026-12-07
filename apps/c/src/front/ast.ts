// ast.ts — the parser's output: declarations, statements and expressions as plain objects with a `k` (kind) and a
// position. Types here are syntactic: declaration specifiers and declarator chains, which sema turns into semantic
// types (types.ts). Nothing here is checked beyond the grammar.

import type { Pos } from '../diag.ts';

export interface Attr {
  name: string;
  /** string and integer arguments as written (expressions for `aligned`) */
  args: (string | Expr)[];
  pos: Pos;
}

export type BaseName =
  | 'void' | '_Bool' | 'char' | 'schar' | 'uchar' | 'short' | 'ushort' | 'int' | 'uint' | 'long' | 'ulong' | 'llong' | 'ullong'
  | 'float' | 'double' | 'ldouble' | 'cfloat' | 'cdouble' | 'cldouble';

export type TypeSpec =
  | { k: 'base'; name: BaseName; pos: Pos }
  /** pack: the `#pragma pack` value in effect at the `{` (the largest member alignment), if any */
  | { k: 'struct'; union: boolean; tag: string | null; members: MemberDecl[] | null; attrs: Attr[]; pos: Pos; pack?: number }
  | { k: 'enum'; tag: string | null; items: EnumItem[] | null; pos: Pos }
  | { k: 'typedef'; name: string; pos: Pos }
  | { k: 'typeof'; expr: Expr | null; type: TypeName | null; pos: Pos };

export interface EnumItem {
  name: string;
  value: Expr | null;
  pos: Pos;
}

export interface Quals {
  const: boolean;
  volatile: boolean;
  restrict: boolean;
  atomic: boolean;
}

export interface DeclSpec {
  storage: 'typedef' | 'extern' | 'static' | 'auto' | 'register' | null;
  /** no type specifier was written (C89's implicit int) */
  implicitInt?: boolean;
  threadLocal: boolean;
  inline: boolean;
  noreturn: boolean;
  quals: Quals;
  type: TypeSpec;
  /** _Alignas operands */
  align: (Expr | TypeName)[];
  attrs: Attr[];
  pos: Pos;
}

export type DeclPart =
  | { k: 'ptr'; quals: Quals }
  | { k: 'array'; size: Expr | null; star: boolean; pos: Pos }
  | {
      k: 'func';
      params: ParamDecl[];
      variadic: boolean;
      proto: boolean;
      pos: Pos;
      /** an identifier list (an old-style declarator): the parameters' names */
      names?: { name: string; pos: Pos }[];
      /** an old-style (K&R) definition: params come from the declaration list (int when not declared there) */
      kr?: boolean;
    };

/** a declarator: the name (null when abstract) and its derivations, from the name outward */
export interface Declarator {
  name: string | null;
  pos: Pos;
  parts: DeclPart[];
  attrs: Attr[];
}

export interface ParamDecl {
  spec: DeclSpec;
  decl: Declarator;
  pos: Pos;
}

export interface TypeName {
  spec: DeclSpec;
  decl: Declarator;
  pos: Pos;
}

export interface MemberDecl {
  spec: DeclSpec;
  /** each declarator with its bitfield width; an anonymous struct or union member has none */
  decls: { decl: Declarator; width: Expr | null }[];
  pos: Pos;
}

export type Designator = { k: 'field'; name: string; pos: Pos } | { k: 'index'; index: Expr; last: Expr | null; pos: Pos };

export type Init = { k: 'expr'; e: Expr; pos: Pos } | { k: 'list'; items: { desig: Designator[]; init: Init }[]; pos: Pos };

export interface InitDecl {
  decl: Declarator;
  init: Init | null;
  asm: string | null;
}

export type Decl =
  | { k: 'decl'; spec: DeclSpec; decls: InitDecl[]; pos: Pos }
  | { k: 'static_assert'; cond: Expr; msg: string | null; pos: Pos };

export interface FuncDef {
  k: 'funcdef';
  spec: DeclSpec;
  decl: Declarator;
  body: Stmt & { k: 'block' };
  pos: Pos;
}

export type External = Decl | FuncDef;

export type Stmt =
  | { k: 'block'; items: (Stmt | Decl)[]; pos: Pos; noScope?: boolean }
  | { k: 'expr'; e: Expr; pos: Pos }
  | { k: 'empty'; pos: Pos }
  | { k: 'if'; cond: Expr; then: Stmt; else: Stmt | null; pos: Pos }
  | { k: 'while'; cond: Expr; body: Stmt; pos: Pos }
  | { k: 'do'; body: Stmt; cond: Expr; pos: Pos }
  | { k: 'for'; init: Decl | Expr | null; cond: Expr | null; step: Expr | null; body: Stmt; pos: Pos }
  | { k: 'switch'; e: Expr; body: Stmt; pos: Pos }
  | { k: 'case'; value: Expr; last: Expr | null; body: Stmt; pos: Pos }
  | { k: 'default'; body: Stmt; pos: Pos }
  | { k: 'label'; name: string; body: Stmt; pos: Pos }
  | { k: 'goto'; name: string; pos: Pos }
  | { k: 'break'; pos: Pos }
  | { k: 'continue'; pos: Pos }
  | { k: 'return'; e: Expr | null; pos: Pos }
  /** GNU basic and extended asm: the template, operands as written (sema accepts only what it can do without assembling) */
  | { k: 'asm'; template: string; outputs: { constraint: string; e: Expr }[]; inputs: { constraint: string; e: Expr }[]; clobbers: string[]; pos: Pos };

export type Expr =
  | { k: 'int'; value: bigint; unsigned: boolean; long: 0 | 1 | 2; decimal: boolean; text: string; pos: Pos }
  /** imag: GNU's imaginary constant (`1.0fi`), of the complex type */
  | { k: 'float'; value: number; suffix: '' | 'f' | 'l'; text: string; pos: Pos; imag?: true }
  | { k: 'char'; value: number; prefix: string; pos: Pos }
  | { k: 'str'; units: number[]; prefix: string; pos: Pos }
  | { k: 'ident'; name: string; pos: Pos }
  | { k: 'binary'; op: string; l: Expr; r: Expr; pos: Pos }
  | { k: 'assign'; op: string; l: Expr; r: Expr; pos: Pos }
  | { k: 'unary'; op: string; e: Expr; pos: Pos }
  | { k: 'postfix'; op: string; e: Expr; pos: Pos }
  | { k: 'cond'; c: Expr; a: Expr; b: Expr; pos: Pos }
  | { k: 'comma'; l: Expr; r: Expr; pos: Pos }
  | { k: 'call'; f: Expr; args: Expr[]; pos: Pos }
  | { k: 'index'; a: Expr; i: Expr; pos: Pos }
  | { k: 'member'; e: Expr; name: string; arrow: boolean; pos: Pos }
  | { k: 'cast'; type: TypeName; e: Expr; pos: Pos }
  | { k: 'sizeof'; e: Expr | null; type: TypeName | null; pos: Pos }
  | { k: 'alignof'; e: Expr | null; type: TypeName | null; pos: Pos }
  | { k: 'compound'; type: TypeName; init: Init; pos: Pos }
  | { k: 'generic'; e: Expr; assocs: { type: TypeName | null; e: Expr }[]; pos: Pos }
  | { k: 'va_arg'; ap: Expr; type: TypeName; pos: Pos }
  | { k: 'offsetof'; type: TypeName; path: Designator[]; pos: Pos }
  /** GCC's __builtin_types_compatible_p(type, type): 1 when the types (qualifiers aside) are compatible */
  | { k: 'typescompat'; a: TypeName; b: TypeName; pos: Pos }
  | { k: 'stmtexpr'; body: Stmt & { k: 'block' }; pos: Pos };

export const noQuals = (): Quals => ({ const: false, volatile: false, restrict: false, atomic: false });
