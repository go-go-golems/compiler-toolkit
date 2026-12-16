import type { Heap, Word } from './heap.ts';
import type { World } from './world.ts';

// Every field is a traced Lisp word. A count or cached hash is a fixnum.
// The nominal header at slot zero distinguishes these records from conditions.
export const TEST = 1, COUNT = 2, GROWTH = 3, THRESHOLD = 4, BUCKETS = 5;
export const KEY = 0, VALUE = 1, NEXT = 2, HASH = 3;
export type TableTest = 'EQ' | 'EQL' | 'EQUAL' | 'EQUALP';

export function isTable(w: World, x: Word) {
  const h = w.heap;
  return h.kind(x) === 'record' && h.length(x) === BUCKETS + 1 && h.get(x, 0) === w.cl('HASH-TABLE');
}

export function tableTest(w: World, table: Word) {
  return w.symbol(w.heap.get(table, TEST)).name as TableTest;
}

export function slot(h: Heap, buckets: Word, hash: Word) {
  return Number(h.integerValue(hash) % BigInt(h.length(buckets)));
}

/** A cursor names the next live entry, never a physical arena offset. */
export function nextEntry(h: Heap, buckets: Word, start: number, next: Word, nil: Word) {
  while (next === nil && start < h.length(buckets)) next = h.get(buckets, start++);
  return { index: start, entry: next };
}
