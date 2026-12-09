// ast.ts — rtq's syntax tree (the rtq document §8). Every node has a position: the file, the line and column where it
// starts, and its source offsets, so that an error names the place and provenance (`b.loc`) can show the text.
//
// The tree holds everything the grammar of §8 accepts, the parts later phases give meaning to included (implicit
// parameters, type parameters, `transitioning`, `transient`, indexed fields, `extern runtime`): the parser
// accepts the whole language, and the checker says which phase a construct belongs to.

export interface Pos {
  file: string;
  line: number;
  col: number;
  /** offsets into the source: the node is source.slice(start, end) */
  start: number;
  end: number;
}

// ---------------------------------------------------------------- types as written
export interface TypeRef {
  kind: 'ref';
  pos: Pos;
  name: string;
  args: TypeExpr[];
}
export interface UnionTypeExpr {
  kind: 'union';
  pos: Pos;
  members: TypeRef[];
}
export type TypeExpr = TypeRef | UnionTypeExpr;

// ---------------------------------------------------------------- declarations
export interface Param {
  pos: Pos;
  /** absent in an extern's signature, which may give types alone */
  name: string | null;
  type: TypeExpr;
}
export interface LabelDecl {
  pos: Pos;
  name: string;
  types: TypeExpr[];
}
export interface TypeParam {
  pos: Pos;
  name: string;
}
export interface Signature {
  implicit: Param[];
  params: Param[];
  result: TypeExpr;
  labels: LabelDecl[];
}

export interface TypeDecl {
  kind: 'type';
  pos: Pos;
  name: string;
  type: TypeExpr;
}
export interface FieldDecl {
  pos: Pos;
  name: string;
  /** `chars[length]`: an indexed field, its length the named field */
  index: string | null;
  type: TypeExpr;
}
export interface ClassDecl {
  kind: 'class';
  pos: Pos;
  name: string;
  transient: boolean;
  /** `@abstract class …`: no object is of the class itself */
  abstract: boolean;
  extends: string | null;
  fields: FieldDecl[];
}
export interface CallableDecl {
  kind: 'macro' | 'builtin';
  pos: Pos;
  name: string;
  transitioning: boolean;
  typeParams: TypeParam[];
  sig: Signature;
  /** null: a declaration without a body (a generic macro specialized elsewhere) */
  body: BlockStmt | null;
}
export interface ExternDecl {
  kind: 'extern';
  pos: Pos;
  what: 'macro' | 'runtime';
  name: string;
  transitioning: boolean;
  sig: Signature;
}
export type Decl = TypeDecl | ClassDecl | CallableDecl | ExternDecl;

export interface SourceFile {
  file: string;
  source: string;
  decls: Decl[];
}

// ---------------------------------------------------------------- statements
export interface BlockStmt {
  kind: 'block';
  pos: Pos;
  stmts: Stmt[];
}
export interface LetStmt {
  kind: 'let';
  pos: Pos;
  /** `const` binds a value once; `let` a variable */
  mutable: boolean;
  name: string;
  type: TypeExpr | null;
  init: Expr;
}
export interface AssignStmt {
  kind: 'assign';
  pos: Pos;
  /** a variable, a field (`o.f = v`) or an element of an indexed field (`s.chars[i] = c`) */
  target: NameExpr | FieldExpr | IndexExpr;
  value: Expr;
}
export interface IfStmt {
  kind: 'if';
  pos: Pos;
  cond: Expr;
  deferred: boolean;
  then: Stmt;
  else: Stmt | null;
}
export interface WhileStmt {
  kind: 'while';
  pos: Pos;
  cond: Expr;
  body: Stmt;
}
export interface ReturnStmt {
  kind: 'return';
  pos: Pos;
  value: Expr | null;
}
export interface GotoStmt {
  kind: 'goto';
  pos: Pos;
  label: string;
  args: Expr[];
}
export interface TryLabel {
  pos: Pos;
  name: string;
  params: Param[];
  deferred: boolean;
  body: BlockStmt;
}
/** `catch (e: JSAny) { … }`: a JavaScript exception thrown by a call inside the try block (Torque's form) */
export interface CatchClause {
  pos: Pos;
  name: string;
  type: TypeExpr;
  body: BlockStmt;
}
export interface TryStmt {
  kind: 'try';
  pos: Pos;
  body: BlockStmt;
  labels: TryLabel[];
  catch: CatchClause | null;
}
export interface Case {
  pos: Pos;
  /** null: `case (HeapObject): …` matches without binding */
  name: string | null;
  type: TypeExpr;
  body: Stmt;
}
export interface TypeswitchStmt {
  kind: 'typeswitch';
  pos: Pos;
  subject: Expr;
  cases: Case[];
}
export interface BreakStmt {
  kind: 'break' | 'continue';
  pos: Pos;
}
export interface ExprStmt {
  kind: 'expr';
  pos: Pos;
  expr: Expr;
}
export type Stmt = BlockStmt | LetStmt | AssignStmt | IfStmt | WhileStmt | ReturnStmt | GotoStmt | TryStmt | TypeswitchStmt | BreakStmt | ExprStmt;

// ---------------------------------------------------------------- expressions
export interface NumberLit {
  kind: 'number';
  pos: Pos;
  /** as written: an integer literal's value is exact as a BigInt */
  text: string;
  /** a literal with a point or an exponent: float64 only */
  float: boolean;
}
/** a string constant: an internalized string of the program's image */
export interface StringLit {
  kind: 'string';
  pos: Pos;
  value: string;
}
/** element `index` of an indexed field: `s.chars[i]` */
export interface IndexExpr {
  kind: 'index';
  pos: Pos;
  field: FieldExpr;
  index: Expr;
}
/** `new C{f: v, …}`: a new object of class C, its fields initialized (an indexed field's elements are not) */
export interface NewExpr {
  kind: 'new';
  pos: Pos;
  class: string;
  inits: { pos: Pos; name: string; value: Expr }[];
}
export interface BoolLit {
  kind: 'bool';
  pos: Pos;
  value: boolean;
}
export interface NameExpr {
  kind: 'name';
  pos: Pos;
  name: string;
}
export type Otherwise =
  | { kind: 'label'; pos: Pos; label: string }
  | { kind: 'goto'; pos: Pos; label: string; args: Expr[] }
  | { kind: 'return'; pos: Pos; value: Expr | null };
export interface CallExpr {
  kind: 'call';
  pos: Pos;
  callee: string;
  typeArgs: TypeExpr[];
  args: Expr[];
  otherwise: Otherwise | null;
}
export interface FieldExpr {
  kind: 'field';
  pos: Pos;
  object: Expr;
  name: string;
}
export interface UnaryExpr {
  kind: 'unary';
  pos: Pos;
  op: '!' | '-' | '~';
  operand: Expr;
}
export type BinaryOp = '||' | '&&' | '|' | '^' | '&' | '==' | '!=' | '<' | '<=' | '>' | '>=' | '<<' | '>>' | '>>>' | '+' | '-' | '*' | '/' | '%';
export interface BinaryExpr {
  kind: 'binary';
  pos: Pos;
  op: BinaryOp;
  left: Expr;
  right: Expr;
}
export type Expr = NumberLit | StringLit | BoolLit | NameExpr | CallExpr | FieldExpr | IndexExpr | NewExpr | UnaryExpr | BinaryExpr;

/** a position as an error message names it */
export const where = (p: Pos): string => `${p.file}:${p.line}:${p.col}`;

/** an error in rtq source: its position and the reason */
export class RtqError extends Error {
  declare pos: Pos;
  declare reason: string;
  constructor(pos: Pos, reason: string) {
    super(`${where(pos)}: ${reason}`);
    this.name = 'RtqError';
    this.pos = pos;
    this.reason = reason;
  }
}
