// model.ts — the data of Q1 that is not a plan operator: the catalog (tables, columns, statistics), column values,
// and the scalar expressions that operators carry as attributes. Expressions are immutable plain data: a rewrite
// builds new ones and never changes one in place, so a plan and its clones can share them.

export type ColumnType = 'int' | 'float' | 'string' | 'bool';
/** A value of a column: null is SQL's NULL. An int is a safe integer; a float any finite binary64 number. */
export type Value = number | string | boolean | null;
/** A column's static type, or 'null' for the type of the NULL literal (it takes the type its context gives it). */
export type Type = ColumnType | 'null';

export interface Column {
  readonly name: string;
  readonly type: ColumnType;
  readonly nullable: boolean;
}
export interface TableStats {
  readonly rows: number;
  /** distinct non-null values per column */
  readonly ndv: Readonly<Record<string, number>>;
  /** fraction of NULLs per column */
  readonly nulls: Readonly<Record<string, number>>;
  readonly range: Readonly<Record<string, readonly [number, number]>>;
}
export interface Table {
  readonly name: string;
  readonly columns: readonly Column[];
  /** a declared primary key (unique, not null) */
  readonly key?: readonly string[];
  readonly stats: TableStats;
}
export interface Catalog {
  readonly tables: Readonly<Record<string, Table>>;
}

/** A bound column: `alias.column` for a scan's column, `node.name` for a computed one (an aggregate, an expression). */
export type ColumnId = string;

export type CmpOp = '=' | '<>' | '<' | '<=' | '>' | '>=';
export type ArithOp = '+' | '-' | '*';

/** Scalar expressions, typed by the binder. */
export type Expr =
  | { readonly kind: 'col'; readonly id: ColumnId }
  /** `type` is present only where the value's own type is not the literal's: an integral FLOAT literal (`3.0`). */
  | { readonly kind: 'lit'; readonly value: Value; readonly type?: 'float' }
  | { readonly kind: 'cmp'; readonly op: CmpOp; readonly args: readonly [Expr, Expr] }
  | { readonly kind: 'and' | 'or'; readonly args: readonly Expr[] }
  | { readonly kind: 'not'; readonly arg: Expr }
  | { readonly kind: 'isnull'; readonly arg: Expr; readonly negated: boolean }
  | { readonly kind: 'arith'; readonly op: ArithOp; readonly args: readonly [Expr, Expr] };

export type AggFn = 'count*' | 'count' | 'sum' | 'min' | 'max' | 'avg';
export interface Agg {
  readonly id: ColumnId;
  readonly fn: AggFn;
  readonly arg?: Expr;
  readonly distinct?: boolean;
}
export interface SortKey {
  readonly expr: Expr;
  readonly desc: boolean;
}

/** A column of a query's result: its name, the column id that holds it, and its type. */
export interface OutputColumn {
  readonly name: string;
  readonly id: ColumnId;
  readonly type: ColumnType;
  readonly nullable: boolean;
}
/** What a query function keeps in `fn.meta`: its result's columns, and whether the result is a list or a bag. */
export interface QueryMeta {
  readonly output: readonly OutputColumn[];
  /** The result is a list (ORDER BY at the root, possibly under LIMIT), else a bag. */
  readonly ordered: boolean;
}

/** A row: its values by column id. */
export type Row = Readonly<Record<ColumnId, Value>>;
/** Every table of the catalog: its rows, each in the table's column order. */
export type Database = Readonly<Record<string, readonly (readonly Value[])[]>>;

/** An error a query raises when it runs: an overflow, or a type error the binder should have prevented. */
export class QueryError extends Error {
  declare code: 'overflow' | 'type';
  constructor(code: 'overflow' | 'type', message: string) {
    super(message);
    this.code = code;
    this.name = 'QueryError';
  }
}

/** A compile-time error at a source position (`line:column: message`). */
export class SourceError extends Error {
  declare line: number;
  declare column: number;
  constructor(line: number, column: number, message: string) {
    super(`${line}:${column}: ${message}`);
    this.line = line;
    this.column = column;
    this.name = 'SourceError';
  }
}
