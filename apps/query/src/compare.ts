// compare.ts — a result against the reference evaluator's: as a bag, or as a list for an ordered query. A FLOAT SUM
// or AVG that a hash aggregate adds in arrival order may differ from the exactly rounded reference value: such a
// column matches when the difference is within the reference evaluator's bound for that value (every summation order
// lies within it). When the bounds cannot decide the comparison (the evaluation makes no claim), the answer is
// `inconclusive`.
import type { Evaluation } from './logical.ts';
import type { ColumnId, QueryMeta, Row, Value } from './model.ts';
import { valuesKey } from './values.ts';

export type Verdict = { readonly ok: true } | { readonly ok: false; readonly reason: string } | { readonly ok: 'inconclusive' };

const show = (meta: QueryMeta, row: Row) => JSON.stringify(meta.output.map(c => row[c.id]));

/** Compare rows `actual` with the reference evaluation `expected` of a query with output `meta`. */
export function compareResult(meta: QueryMeta, expected: Evaluation, actual: readonly Row[]): Verdict {
  const ids = meta.output.map(c => c.id);
  const bounded = ids.filter(id => expected.bounded.has(id));
  const exact = ids.filter(id => !expected.bounded.has(id));
  if (actual.length !== expected.rows.length)
    return { ok: false, reason: `${actual.length} rows, expected ${expected.rows.length}` };
  const key = (row: Row, cols: readonly ColumnId[]) => valuesKey(cols.map(c => row[c]));
  const close = (a: Value, b: Value, bound: number) =>
    a === null || b === null ? a === b : Math.abs((a as number) - (b as number)) <= bound;
  const matches = (e: Row, a: Row) =>
    key(e, exact) === key(a, exact) && bounded.every(c => close(e[c], a[c], expected.bound(e)?.[c] ?? 0));
  if (!bounded.length) {
    const es = expected.rows.map(r => key(r, ids)),
      as = actual.map(r => key(r, ids));
    if (!meta.ordered) {
      es.sort();
      as.sort();
    }
    const i = es.findIndex((e, k) => e !== as[k]);
    return i < 0 ? { ok: true } : { ok: false, reason: `row ${i}: got ${as[i]}, expected ${es[i]}` };
  }
  if (!expected.claim) return { ok: 'inconclusive' };
  if (meta.ordered) {
    const i = expected.rows.findIndex((e, k) => !matches(e, actual[k]));
    return i < 0 ? { ok: true } : { ok: false, reason: `row ${i}: got ${show(meta, actual[i])}, expected ${show(meta, expected.rows[i])}` };
  }
  // a bag: match each reference row with an unused actual row
  const unused = [...actual];
  for (const e of expected.rows) {
    const i = unused.findIndex(a => matches(e, a));
    if (i < 0) return { ok: false, reason: `no row matches ${show(meta, e)}` };
    unused.splice(i, 1);
  }
  return { ok: true };
}
