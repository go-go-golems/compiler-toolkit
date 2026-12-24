import type { Aggregate, Row, Value } from './parser.ts';

// Prefix each field with a domain tag and its length in UTF-16 code units.
// Arbitrary quoted strings may include digits, separators or unpaired surrogates.
function field(value: Value) {
  const text = typeof value === 'object' ? value.text : String(value);
  const tag = typeof value === 'object' ? 'q' : typeof value === 'string' ? 's' : 'i';
  return tag + text.length + ':' + text;
}

function prefixKey(row: Row, columns: number): string {
  let key = '';
  for (let i = 0; i < columns; i++) key += field(row[i]);
  return key;
}
export function tupleKey(row: Row): string { return prefixKey(row, row.length); }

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

const last = (row: Row) => row[row.length - 1] as bigint;

// Each instance owns its indexes. Rows are frozen, so frontiers and stable
// sets may reference the same tuple without retaining a second mutable copy.
// To build a key costs more than to look it up. So who has the key of a row
// passes it on, and a new row has the same one in every relation it is put in.
export class Relation {
  readonly aggregate: Aggregate | undefined;
  readonly #rows = new Map<string, Row>();
  readonly #indexes = new Map<string, Index>();
  constructor(aggregate?: Aggregate) { this.aggregate = aggregate; }
  get size() { return this.#rows.size; }
  rows() { return this.#rows.values(); }
  /** the rows with their keys */
  entries() { return this.#rows.entries(); }
  /** What a row is found by: all columns, or without an aggregate. */
  keyOf(row: Row): string { return prefixKey(row, this.aggregate ? row.length - 1 : row.length); }
  /** the stored object of exactly this row */
  get(row: Row, key = this.keyOf(row)): Row | undefined {
    const found = this.#rows.get(key);
    return found && this.aggregate && last(found) !== last(row) ? undefined : found;
  }
  /** exactly this row */
  has(row: Row, key = this.keyOf(row)): boolean { return this.get(row, key) !== undefined; }
  /** With an aggregate: the row whose place another one would take. */
  holder(key: string): Row | undefined { return this.aggregate && this.#rows.get(key); }
  /** this row or a better one: a rule that finds it has found nothing new */
  covers(row: Row, key = this.keyOf(row)): boolean {
    const found = this.#rows.get(key);
    if (!found || !this.aggregate) return found !== undefined;
    return this.aggregate === 'min' ? last(row) >= last(found) : this.aggregate === 'max' ? last(row) <= last(found) : last(row) === last(found);
  }

  /** False if the relation covers the row. Otherwise it takes the place of its holder. */
  add(row: Row, key = this.keyOf(row)): boolean {
    if (this.covers(row, key)) return false;
    const holder = this.holder(key);
    if (holder) this.remove(holder, key);
    this.#rows.set(key, Object.freeze(row));
    for (const index of this.#indexes.values()) indexRow(index, row);
    return true;
  }
  remove(row: Row, key = this.keyOf(row)) {
    const existing = this.get(row, key);
    if (!existing) return;
    this.#rows.delete(key);
    for (const index of this.#indexes.values()) {
      const key = projection(index.columns, existing);
      const bucket = index.buckets.get(key)!;
      bucket.delete(existing);
      if (!bucket.size) index.buckets.delete(key);
    }
  }
  /** The row that starts with the first `columns` of these values: all of them, or all but an aggregate. No index is needed. */
  starting(values: Row, columns: number): Row | undefined { return this.#rows.get(prefixKey(values, columns)); }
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
  const result = new Relation(left.aggregate);
  // Lost rows are kept without `aggregate`, because a relation can lose several rows of one key.
  const same = left.aggregate === right.aggregate;
  for (const [key, row] of left.entries()) if (!right.has(row, same ? key : undefined)) result.add(row, key);
  return result;
}
