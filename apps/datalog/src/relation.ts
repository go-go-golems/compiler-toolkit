import type { Row, Value } from './parser.ts';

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
  readonly #rows = new Map<string, Row>();
  readonly #indexes = new Map<string, Index>();
  get size() { return this.#rows.size; }
  rows() { return this.#rows.values(); }
  has(row: Row): boolean { return this.#rows.has(tupleKey(row)); }

  add(row: Row): boolean {
    const key = tupleKey(row);
    if (this.#rows.has(key)) return false;
    this.#rows.set(key, Object.freeze(row));
    for (const index of this.#indexes.values()) indexRow(index, row);
    return true;
  }
  remove(row: Row) {
    const key = tupleKey(row), existing = this.#rows.get(key);
    if (!existing) return;
    this.#rows.delete(key);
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
