// expr.ts — what the compiler reads from a scalar expression: its type, the columns it reads, whether it can raise,
// its conjuncts; and the expression rewrites the rules use: substitution and predicate folding (R7). Expressions
// are immutable: every function here builds new ones.
import { QueryError } from './model.ts';
import type { ColumnId, ColumnType, Expr, Type } from './model.ts';
import { compare } from './values.ts';

/** Canonical JSON of plain data: object keys sorted, -0 written as 0. Equal texts are equal data. */
export function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && Object.is(value, -0)) return '0';
    return value === undefined ? 'null' : JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const o = value as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter(k => o[k] !== undefined)
    .sort()
    .map(k => `${JSON.stringify(k)}:${canonical(o[k])}`)
    .join(',')}}`;
}

/** The direct operands of an expression. */
export const operands = (e: Expr): readonly Expr[] => ('args' in e ? e.args : 'arg' in e ? [e.arg] : []);

/** The column ids an expression reads. */
export function reads(e: Expr, out = new Set<ColumnId>()): Set<ColumnId> {
  if (e.kind === 'col') out.add(e.id);
  else for (const a of operands(e)) reads(a, out);
  return out;
}
/** Whether an expression reads one of the columns. */
export const readsAny = (e: Expr, cols: ReadonlySet<ColumnId>): boolean => [...reads(e)].some(c => cols.has(c));

/** An expression that cannot raise: no arithmetic (the only expression that raises, an overflow). */
export const safe = (e: Expr): boolean => e.kind !== 'arith' && operands(e).every(safe);
/** An expression that can raise (it has arithmetic). */
export const canOverflow = (e: Expr): boolean => !safe(e);

/** Whether every column an expression reads is in the scope. */
export const inScope = (e: Expr, cols: ReadonlyMap<ColumnId, unknown>): boolean =>
  e.kind === 'col' ? cols.has(e.id) : operands(e).every(x => inScope(x, cols));

/** A literal's type: its `type` when present (an integral FLOAT literal), else its value's. */
export function literalType(e: Extract<Expr, { kind: 'lit' }>): Type {
  if (e.type) return e.type;
  const v = e.value;
  return v === null
    ? 'null'
    : typeof v === 'number'
      ? Number.isSafeInteger(v)
        ? 'int'
        : 'float'
      : typeof v === 'boolean'
        ? 'bool'
        : 'string';
}

/** The type of an expression in a scope of column types; `fail` reports an ill-typed one (the binder prevents those). */
export function exprType(
  e: Expr,
  types: ReadonlyMap<ColumnId, Type>,
  fail: (message: string) => never = message => {
    throw new QueryError('type', message);
  },
): Type {
  const expr = (arg: Expr) => exprType(arg, types, fail);
  switch (e.kind) {
    case 'col':
      return types.get(e.id) ?? fail(`unproduced column ${e.id}`);
    case 'lit':
      return literalType(e);
    case 'cmp': {
      const a = expr(e.args[0]),
        b = expr(e.args[1]);
      if (a !== 'null' && b !== 'null' && a !== b && ![a, b].every(t => t === 'int' || t === 'float'))
        fail('incompatible comparison types');
      return 'bool';
    }
    case 'and':
    case 'or':
      for (const arg of e.args) if (!['bool', 'null'].includes(expr(arg))) fail('expected boolean');
      return 'bool';
    case 'not':
      if (!['bool', 'null'].includes(expr(e.arg))) fail('expected boolean');
      return 'bool';
    case 'isnull':
      expr(e.arg);
      return 'bool';
    case 'arith': {
      const a = expr(e.args[0]),
        b = expr(e.args[1]);
      if (![a, b].every(t => ['int', 'float', 'null'].includes(t))) fail('expected numeric');
      return a === 'float' || b === 'float' ? 'float' : 'int';
    }
  }
}

/** The type of an aggregate's result from its argument's type. */
export function aggregateType(fn: string, arg: Type): ColumnType {
  return fn === 'count' || fn === 'count*' ? 'int' : fn === 'avg' ? 'float' : arg === 'null' ? 'string' : arg;
}

export const TRUE: Expr = { kind: 'lit', value: true };
const lit = (value: boolean | null): Expr => ({ kind: 'lit', value });

/** The conjuncts of a predicate: nested ANDs flattened, TRUE dropped. */
export function conjuncts(e: Expr): Expr[] {
  if (e.kind === 'and') return e.args.flatMap(conjuncts);
  return e.kind === 'lit' && e.value === true ? [] : [e];
}
/** The conjunction of predicates: TRUE for none, the predicate itself for one. */
export function conjunction(es: readonly Expr[]): Expr {
  return es.length === 0 ? TRUE : es.length === 1 ? es[0] : { kind: 'and', args: [...es] };
}

/** `e` with every column of `by` replaced by its expression (R5's p[X]). */
export function substitute(e: Expr, by: ReadonlyMap<ColumnId, Expr>): Expr {
  switch (e.kind) {
    case 'col':
      return by.get(e.id) ?? e;
    case 'lit':
      return e;
    case 'not':
    case 'isnull':
      return { ...e, arg: substitute(e.arg, by) };
    case 'and':
    case 'or':
      return { ...e, args: e.args.map(a => substitute(a, by)) };
    default:
      return { ...e, args: [substitute(e.args[0], by), substitute(e.args[1], by)] };
  }
}

/**
 * R7's predicate folding: a comparison of two literals evaluated; a comparison with a NULL literal whose other side
 * cannot raise is NULL; `x = x` is TRUE for a NOT NULL column; IS NULL of a literal evaluated; NOT of a literal; TRUE
 * dropped from AND and FALSE from OR (an AND with a FALSE argument, or an OR with a TRUE one, is that literal when
 * every argument is safe: errors are strict). Idempotent.
 */
export function fold(e: Expr, notNull: (id: ColumnId) => boolean): Expr {
  const f = (x: Expr) => fold(x, notNull);
  switch (e.kind) {
    case 'col':
    case 'lit':
    case 'arith':
      return e;
    case 'isnull': {
      const a = f(e.arg);
      return a.kind === 'lit' ? lit((a.value === null) !== e.negated) : { ...e, arg: a };
    }
    case 'not': {
      const a = f(e.arg);
      return a.kind === 'lit' && (a.value === null || typeof a.value === 'boolean')
        ? lit(a.value === null ? null : !a.value)
        : { ...e, arg: a };
    }
    case 'cmp': {
      const [a, b] = e.args.map(f) as [Expr, Expr];
      if (a.kind === 'lit' && b.kind === 'lit') {
        const t = compare(e.op, a.value, b.value);
        return lit(t === 'unknown' ? null : t === 'true');
      }
      if ((a.kind === 'lit' && a.value === null && safe(b)) || (b.kind === 'lit' && b.value === null && safe(a))) return lit(null);
      if (e.op === '=' && a.kind === 'col' && b.kind === 'col' && a.id === b.id && notNull(a.id)) return TRUE;
      return { ...e, args: [a, b] };
    }
    case 'and':
    case 'or': {
      const unit = e.kind === 'and';
      const args = e.args.map(f).filter(a => !(a.kind === 'lit' && a.value === unit));
      if (args.some(a => a.kind === 'lit' && a.value === !unit) && args.every(safe)) return lit(!unit);
      return args.length === 0 ? lit(unit) : args.length === 1 ? args[0] : { ...e, args };
    }
  }
}
