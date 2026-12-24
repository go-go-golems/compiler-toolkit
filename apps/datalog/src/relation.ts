import type { Best, Row, Value } from './parser.ts';

// Prefix each field with a domain tag and its length in UTF-16 code units.
// Arbitrary quoted strings may include digits, separators or unpaired surrogates.
function field(value: Value) {
  const text = typeof value === 'object' ? value.text : String(value);
  const tag = typeof value === 'object' ? 'q' : typeof value === 'string' ? 's' : 'i';
  return tag + text.length + ':' + text;
}

export function tupleKey(row: Row): string {
  let key = '';
  for (const v of row) key += field(v);
  return key;
}

interface Index {
  columns: readonly number[];
  buckets: Map<string, Set<Row>>;
}
function projection(columns: readonly number[], row: Row): string {
  let key = '';
  for (const i of columns) key += field(row[i]);
  return key;
}
function indexRow(index: Index, row: Row) {
  const key = projection(index.columns, row);
  let bucket = index.buckets.get(key);
  if (!bucket) index.buckets.set(key, bucket = new Set());
  bucket.add(row);
}

// Each instance owns its indexes. Rows are frozen, so frontiers and stable
// sets may reference the same tuple without retaining a second mutable copy.
export class Relation {
  readonly best: Best | undefined;
  // with best values: the row for each combination of the other columns
  readonly #holders = new Map<string, Row>();
  readonly #rows = new Map<string, Row>();
  readonly #indexes = new Map<string, Index>();
  constructor(best?: Best) { this.best = best; }
  get size() { return this.#rows.size; }
  rows() { return this.#rows.values(); }
  /** exactly this row */
  has(row: Row): boolean { return this.#rows.has(tupleKey(row)); }
  /** The row whose place a better one would take. */
  holder(row: Row): Row | undefined { return this.best && this.#holders.get(tupleKey(row.slice(0, -1))); }
  /** this row or a better one: a rule that finds it has found nothing new */
  covers(row: Row): boolean {
    if (!this.best) return this.has(row);
    const holder = this.holder(row);
    if (!holder) return false;
    const [x, y] = [row, holder].map(r => r[r.length - 1] as bigint);
    return this.best === 'min' ? x >= y : x <= y;
  }

  /** False if the relation covers the row. A better one takes the place of its holder. */
  add(row: Row): boolean {
    if (this.covers(row)) return false;
    if (this.best) {
      const holder = this.holder(row);
      if (holder) this.remove(holder);
      this.#holders.set(tupleKey(row.slice(0, -1)), row);
    }
    this.#rows.set(tupleKey(row), Object.freeze(row));
    for (const index of this.#indexes.values()) indexRow(index, row);
    return true;
  }
  remove(row: Row) {
    const key = tupleKey(row), existing = this.#rows.get(key);
    if (!existing) return;
    this.#rows.delete(key);
    if (this.best) this.#holders.delete(tupleKey(row.slice(0, -1)));
    for (const index of this.#indexes.values()) {
      const key = projection(index.columns, existing);
      const bucket = index.buckets.get(key)!;
      bucket.delete(existing);
      if (!bucket.size) index.buckets.delete(key);
    }
  }
  probe(columns: readonly number[], values: Row, work: { indexBuilds: number }): Iterable<Row> {
    const layout = columns.join(',');
    let index = this.#indexes.get(layout);
    if (!index) {
      work.indexBuilds++;
      index = { columns, buckets: new Map() };
      for (const row of this.rows()) indexRow(index, row);
      this.#indexes.set(layout, index);
    }
    return index.buckets.get(tupleKey(values)) ?? [];
  }
}

export function difference(left: Relation, right: Relation): Relation {
  const result = new Relation();
  for (const row of left.rows()) if (!right.has(row)) result.add(row);
  return result;
}
