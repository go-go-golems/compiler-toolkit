// model.ts — what a query is about, as plain data: types, values, tables, slow functions and expressions.
// An expression is never changed in place, so plans can share them.

/** Numbers are doubles. An INTEGER result outside ±(2^53 - 1) stops the query with an error. */
export type SqlType = 'integer' | 'real' | 'text' | 'boolean';
/** null is SQL's NULL. */
export type Value = number | string | boolean | null;

/** A place in the SQL text: offsets, the end not included. */
export interface Span {
  readonly start: number;
  readonly end: number;
}

/** Something in the SQL text that cannot be compiled, and where. */
export class SqlError extends Error {
  declare readonly at: Span;
  constructor(message: string, at: Span) {
    super(message);
    this.name = 'SqlError';
    this.at = at;
  }
}

export interface Column {
  readonly name: string;
  readonly type: SqlType;
}
export interface Table {
  readonly name: string;
  readonly columns: readonly Column[];
  readonly rows: number;
  /** the columns in which no value occurs twice: a join on one of them finds at most one row */
  readonly unique: ReadonlySet<string>;
  /** the columns that contain NULL */
  readonly nulls: ReadonlySet<string>;
}

/** What the compiler knows about a slow function. How it gets its answers is the engine's business. */
export interface Slow {
  readonly name: string;
  readonly args: readonly SqlType[];
  readonly returns: SqlType;
  /** what a call costs, compared with the other slow functions */
  readonly cost: number;
  /** how often a condition on it holds, between 0 and 1: decides which of two such conditions comes first */
  readonly holds: number;
}
export interface Catalog {
  readonly tables: ReadonlyMap<string, Table>;
  readonly functions: ReadonlyMap<string, Slow>;
}

/**
 * An expression over columns. `call` is an operator or function that costs nothing (scalar.ts), `ask` a slow one.
 * Column ids are `alias.column` for tables, `g1.0` for a group's keys and aggregates, `a1` for an answer.
 */
export type Expr = { readonly type: SqlType; readonly at?: Span } & (
  | { readonly kind: 'col'; readonly id: string }
  | { readonly kind: 'lit'; readonly value: Value }
  | { readonly kind: 'call' | 'ask'; readonly fn: string; readonly args: readonly Expr[] }
);
export type Ask = Extract<Expr, { kind: 'call' | 'ask' }>;

export interface SortKey {
  readonly expr: Expr;
  readonly desc: boolean;
}
export type AggName = 'count' | 'sum' | 'avg' | 'min' | 'max' | 'group_concat';
export interface Agg {
  readonly id: string;
  readonly fn: AggName;
  /** none for count(*) */
  readonly arg?: Expr;
  readonly distinct?: boolean;
  /** group_concat's separator */
  readonly between?: string;
  readonly type: SqlType;
}
export interface Output {
  readonly name: string;
  readonly expr: Expr;
}
