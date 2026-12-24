// expr.ts — reading and rewriting expressions: which columns and slow calls are in one, its text, its value.
import type { Agg, Ask, Expr, Span, SqlType, Value } from './model.ts';
import { SCALARS } from './scalar.ts';

export const col = (id: string, type: SqlType, at?: Span): Expr => ({ kind: 'col', id, type, at });
export const lit = (value: Value, type: SqlType, at?: Span): Expr => ({ kind: 'lit', value, type, at });
export const TRUE: Expr = lit(true, 'boolean');

export const operands = (e: Expr): readonly Expr[] => ('args' in e ? e.args : []);

/** The ids of the columns an expression reads. */
export function reads(e: Expr, out = new Set<string>()): Set<string> {
  if (e.kind === 'col') out.add(e.id);
  for (const a of operands(e)) reads(a, out);
  return out;
}
/** The table or group a column id belongs to: `r` for `r.body`. Answers and distinct keys stand for themselves. */
export const owner = (id: string): string => id.slice(0, id.indexOf('.') + 1 || undefined).replace(/\.$/, '');

export const hasAsk = (e: Expr): boolean => e.kind === 'ask' || operands(e).some(hasAsk);

/** The expression with every column, call and slow call that `f` has something for replaced by it, from the top. */
export function replace(e: Expr, f: (e: Expr) => Expr | undefined): Expr {
  const r = f(e);
  if (r) return r;
  if (!('args' in e)) return e;
  const args = e.args.map(a => replace(a, f));
  return args.every((a, i) => a === e.args[i]) ? e : { ...e, args };
}

/** A call of a scalar function, evaluated at once if every argument is a literal. */
export function call(fn: string, args: readonly Expr[], type: SqlType, at?: Span): Expr {
  if (args.length && args.every(a => a.kind === 'lit')) {
    try {
      return lit(SCALARS.get(fn)!.eval(args.map(a => (a as { value: Value }).value), type), type, at);
    } catch {
      // an overflow: it happens when the query runs, if it is needed
    }
  }
  if (fn === 'and' || fn === 'or') {
    const flat = args.flatMap(a => (a.kind === 'call' && a.fn === fn ? a.args : [a]));
    const unit = fn === 'and';
    const kept = flat.filter(a => !(a.kind === 'lit' && a.value === unit));
    if (!kept.length) return lit(unit, 'boolean', at);
    if (kept.some(a => a.kind === 'lit' && a.value === !unit)) return lit(!unit, 'boolean', at);
    if (kept.length === 1) return kept[0];
    args = kept;
  }
  return { kind: 'call', fn, args, type, at };
}
export const and = (...args: readonly Expr[]): Expr => call('and', args, 'boolean', args[0]?.at);
export const not = (e: Expr): Expr => (e.kind === 'call' && e.fn === 'not' ? e.args[0] : call('not', [e], 'boolean', e.at));
export const isNull = (e: Expr): Expr => call('is null', [e], 'boolean', e.at);
export const conjuncts = (e: Expr): readonly Expr[] =>
  e.kind === 'call' && e.fn === 'and' ? e.args : e.kind === 'lit' && e.value === true ? [] : [e];

/** The value of an expression without slow calls. */
export function evaluate(e: Expr, get: (id: string) => Value): Value {
  switch (e.kind) {
    case 'lit': return e.value;
    case 'col': return get(e.id);
    case 'call': return SCALARS.get(e.fn)!.eval(e.args.map(a => evaluate(a, get)), e.type);
    case 'ask': throw new Error(`${e.fn} is a slow function: it has to become a column first`);
  }
}

/**
 * Whether an expression can be NULL, given the columns and owners that can. The answer of a slow function always can:
 * it is NULL for a NULL argument, and nothing is known about the function.
 */
export function canBeNull(e: Expr, nullable: ReadonlySet<string>): boolean {
  if (e.kind === 'lit') return e.value === null;
  if (e.kind === 'col') return !e.id.includes('.') || nullable.has(e.id) || nullable.has(owner(e.id));
  if (e.kind === 'ask' || e.fn === '/' || e.fn === '%') return true;
  if (e.fn === 'is null') return false;
  return e.fn === 'coalesce' ? e.args.every(a => canBeNull(a, nullable)) : e.args.some(a => canBeNull(a, nullable));
}

/** Whether an expression is NULL for a row whose columns all are, such as one that a LEFT JOIN found no match for. */
export function nullWithout(e: Expr): boolean {
  if (e.kind === 'col') return true;
  if (e.kind === 'lit') return e.value === null;
  if (e.kind === 'ask' || SCALARS.get(e.fn)!.strict) return e.args.some(nullWithout);
  return (e.fn === 'and' || e.fn === 'or' || e.fn === 'coalesce') && e.args.every(nullWithout);
}

const LEVEL: Record<string, number> = {
  or: 1, and: 2, not: 3, '=': 4, '<>': 4, 'is null': 4, like: 4, '<': 5, '<=': 5, '>': 5, '>=': 5,
  '+': 6, '-': 6, '*': 7, '/': 7, '%': 7, '||': 8, neg: 9,
};
/** The expression as SQL. Two expressions with the same text mean the same. */
export function show(e: Expr, around = 0): string {
  if (e.kind === 'col') return e.id;
  if (e.kind === 'lit') return typeof e.value === 'string' ? `'${e.value.replaceAll("'", "''")}'` : e.value === null ? 'NULL' : String(e.value).toUpperCase();
  const level = e.kind === 'call' ? LEVEL[e.fn] : undefined;
  const { fn, args } = e;
  if (!level) {
    if (fn === 'case') {
      const whens = args.slice(0, -1).map((a, i) => (i % 2 ? 'THEN ' : 'WHEN ') + show(a));
      return `CASE ${whens.join(' ')} ELSE ${show(args[args.length - 1])} END`;
    }
    const cast = / to (\w+)$/.exec(fn);
    return cast ? `CAST(${show(args[0])} AS ${cast[1].toUpperCase()})` : `${fn}(${args.map(a => show(a)).join(', ')})`;
  }
  const text = fn === 'not' && args[0].kind === 'call' && args[0].fn === 'is null' ? `${show(args[0].args[0], 5)} IS NOT NULL`
    : fn === 'not' ? `NOT ${show(args[0], level)}`
    : fn === 'neg' ? `-${show(args[0], level)}`
    : fn === 'is null' ? `${show(args[0], level + 1)} IS NULL`
    : args.map((a, i) => show(a, i ? level + 1 : level)).join(` ${fn.toUpperCase()} `);
  return level < around ? `(${text})` : text;
}
export const showAgg = (a: Agg): string =>
  `${a.fn}(${a.distinct ? 'DISTINCT ' : ''}${a.arg ? show(a.arg) : '*'}${a.between !== undefined && a.between !== ',' ? `, '${a.between}'` : ''})`;

/** The slow calls in an expression, an inner one before the one that reads its answer. */
export function asksIn(e: Expr, out: Ask[] = []): Ask[] {
  for (const a of operands(e)) asksIn(a, out);
  if (e.kind === 'ask') out.push(e);
  return out;
}
