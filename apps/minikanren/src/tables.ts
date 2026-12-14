import type { Value } from './terms.ts';
import { walk } from './unify.ts';
import type { Substitution, Work } from './unify.ts';

// Extensional relations are ordered bags of ground atomic tuples. A separate
// map per key component preserves exact BigInt, symbol and nil identities.
export type Atom = string | bigint | null;
export type Row = readonly Atom[];
export interface Table {
  params: string[];
  rows: readonly Row[];
}
interface Bucket {
  columns: Map<Atom, Bucket>;
  rows: Row[];
}
export interface Index {
  key: number[];
  root: Bucket;
}
const bucket = (): Bucket => ({ columns: new Map(), rows: [] });

export function buildIndex(table: Table, key: number[]): Index {
  const root = bucket();
  for (const row of table.rows) {
    let current = root;
    for (const col of key) {
      const value = row[col];
      if (!current.columns.has(value)) current.columns.set(value, bucket());
      current = current.columns.get(value)!;
    }
    current.rows.push(row);
  }
  return { key, root };
}

export function probe(index: Index, args: Value[], s: Substitution, work: Work): readonly Row[] {
  work.probes++;
  let current = index.root;
  for (const col of index.key) {
    const atom = walk(args[col], s, work);
    // A pair cannot equal an atomic fact. A variable here violates the
    // compiler's groundness proof, even if no row would have matched.
    if (atom !== null && typeof atom === 'object') {
      if ('variable' in atom) throw new Error('open variable in index key');
      return [];
    }
    const next = current.columns.get(atom);
    if (!next) return [];
    current = next;
  }
  return current.rows;
}
