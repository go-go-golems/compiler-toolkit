// values.ts — SQL's value semantics for Q1: Kleene's three-valued logic for predicates (a comparison with NULL on
// either side is unknown), ORDER BY's total order (NULL first ascending), and the equality GROUP BY and DISTINCT use
// (NULL equals NULL, -0 equals 0). The values compared are of one column type (the binder rejects comparisons across
// types), except INT against FLOAT, which compare as numbers.
import type { CmpOp, Value } from './model.ts';

export type Truth = 'true' | 'false' | 'unknown';

export const and = (a: Truth, b: Truth): Truth =>
  a === 'false' || b === 'false' ? 'false' : a === 'true' && b === 'true' ? 'true' : 'unknown';
export const or = (a: Truth, b: Truth): Truth =>
  a === 'true' || b === 'true' ? 'true' : a === 'false' && b === 'false' ? 'false' : 'unknown';
export const not = (a: Truth): Truth => (a === 'true' ? 'false' : a === 'false' ? 'true' : 'unknown');

/** A value read as a truth value: NULL is unknown. */
export const truth = (v: Value): Truth => (v === null ? 'unknown' : v ? 'true' : 'false');
/** A truth value as a column value: unknown is NULL. */
export const asValue = (t: Truth): Value => (t === 'unknown' ? null : t === 'true');

/** The order of two non-null values of one type: numbers numerically, strings by UTF-16 code unit, false < true. */
function cmp(a: Exclude<Value, null>, b: Exclude<Value, null>): -1 | 0 | 1 {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** SQL comparison: unknown when either side is NULL. */
export function compare(op: CmpOp, a: Value, b: Value): Truth {
  if (a === null || b === null) return 'unknown';
  const c = cmp(a, b);
  const r =
    op === '=' ? c === 0 : op === '<>' ? c !== 0 : op === '<' ? c < 0 : op === '<=' ? c <= 0 : op === '>' ? c > 0 : c >= 0;
  return r ? 'true' : 'false';
}

/** ORDER BY: NULL first ascending; numbers numerically; strings by code unit; false < true. */
export function order(a: Value, b: Value): -1 | 0 | 1 {
  if (a === null || b === null) return a === b ? 0 : a === null ? -1 : 1;
  return cmp(a, b);
}

/** The canonical text of a list of values: two lists are equal under GROUP BY's equality exactly when their texts are. */
export const valuesKey = (values: readonly Value[]): string => JSON.stringify(values);
