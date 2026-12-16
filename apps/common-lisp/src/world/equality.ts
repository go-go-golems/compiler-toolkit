import { structureStart } from './structures.ts';
import { BUCKETS, COUNT, HASH, KEY, NEXT, TEST, VALUE, isTable, nextEntry, slot, tableTest, type TableTest } from './table-storage.ts';
import { equalNumbers, numeric } from './arithmetic.ts';
import { arrayInfo, isStringElement, rowMajorRef } from './arrays.ts';
import { upcase } from './characters.ts';
import { isPathname, pathnameKey } from './pathnames.ts';
import type { World } from './world.ts';
import type { Heap, Word } from './heap.ts';

/** CATCH and EQL share the same numeric, character and identity semantics. */
export function eql(h: Heap, a: Word, b: Word): boolean {
  if (a === b) return true;
  const kind = h.kind(a);
  if (kind !== h.kind(b)) return false;
  switch (kind) {
    case 'integer': return h.integerValue(a) === h.integerValue(b);
    case 'float': return h.floatFormat(a) === h.floatFormat(b) && Object.is(h.floatValue(a), h.floatValue(b));
    case 'ratio': case 'complex':
      return eql(h, h.get(a, 0), h.get(b, 0)) && eql(h, h.get(a, 1), h.get(b, 1));
    default: return false;
  }
}

export function equivalent(w: World, test: TableTest, a: Word, b: Word): boolean {
  if (test === 'EQ') return a === b;
  if (test === 'EQL') return eql(w.heap, a, b);
  return equal(w, test, a, b);
}

type Pair = [Word, Word];
type Work = Pair
  | { kind: 'array'; left: Word; right: Word; index: number; limit: number }
  | { kind: 'table'; left: Word; right: Word; test: TableTest; index: number; next: Word }
  | { kind: 'key'; source: Word; candidate: Word; checkpoint: number };

/** One cursor per open array or table. A pair of identities breaks cycles
 * even when sharing differs. EQUALP key searches can be nested, so matching
 * a candidate key uses the same worklist as matching a table value. */
export function equal(w: World, op: 'EQUAL' | 'EQUALP', a: Word, b: Word): boolean {
  const h = w.heap, pending: Work[] = [[a, b]];
  const seen = new Map<Word, Set<Word>>(), tentative: Pair[] = [];
  let trials = 0;

  function probe(test: TableTest, source: Word, candidate: Word): boolean {
    const hash = h.get(source, HASH), key = h.get(source, KEY);
    for (let e = candidate; e !== w.nil; e = h.get(e, NEXT)) {
      if (h.get(e, HASH) !== hash) continue;
      const other = h.get(e, KEY);
      if (test === 'EQUALP' && key !== other) {
        trials++;
        pending.push({ kind: 'key', source, candidate: e, checkpoint: tentative.length }, [key, other]);
        return true;
      }
      if (equivalent(w, test, key, other)) {
        pending.push([h.get(source, VALUE), h.get(e, VALUE)]);
        return true;
      }
    }
    return false;
  }

  function step(item: Work): boolean {
    if (!Array.isArray(item)) {
      if (item.kind === 'key') {
        // A matching key determines the entry uniquely under this test.
        if (!--trials) tentative.length = 0;
        pending.push([h.get(item.source, VALUE), h.get(item.candidate, VALUE)]);
        return true;
      }
      if (item.kind === 'table') {
        const { index, entry } = nextEntry(h, item.left, item.index, item.next, w.nil);
        if (entry === w.nil) return true;
        item.index = index;
        item.next = h.get(entry, NEXT);
        pending.push(item);
        return probe(item.test, entry, h.get(item.right, slot(h, item.right, h.get(entry, HASH))));
      }
      const { left, right, index } = item;
      if (++item.index < item.limit) pending.push(item);
      pending.push([rowMajorRef(h, left, index), rowMajorRef(h, right, index)]);
      return true;
    }
    const [x, y] = item;
    if (eql(h, x, y)) return true;
    const left = h.kind(x), right = h.kind(y);
    if (left === 'record' && isPathname(w, x))
      return isPathname(w, y) && pathnameKey(w, x, op === 'EQUALP') === pathnameKey(w, y, op === 'EQUALP');
    if (op === 'EQUALP') {
      if (numeric(left) && numeric(right)) return equalNumbers(h, x, y);
      if (left === 'character' && right === 'character')
        return upcase(h.characterValue(x)) === upcase(h.characterValue(y));
    }
    if (seen.get(x)?.has(y)) return true;
    if (left === 'pair' && right === 'pair') {
      pending.push([h.get(x, 1), h.get(y, 1)], [h.get(x, 0), h.get(y, 0)]);
    } else if (op === 'EQUALP' && left === 'record' && w.structures.of(x)) {
      if (w.structures.of(x) !== w.structures.of(y)) return false;
      for (let i = h.length(x) - 1; i >= structureStart; i--) pending.push([h.get(x, i), h.get(y, i)]);
    } else if (op === 'EQUALP' && isTable(w, x)) {
      if (!isTable(w, y) || h.get(x, COUNT) !== h.get(y, COUNT) || h.get(x, TEST) !== h.get(y, TEST))
        return false;
      pending.push({ kind: 'table', left: h.get(x, BUCKETS), right: h.get(y, BUCKETS),
        test: tableTest(w, x), index: 0, next: w.nil });
    } else {
      const p = arrayInfo(h, x), q = arrayInfo(h, y);
      if (!p || !q || p.dimensions.length !== q.dimensions.length) return false;
      const vector = p.dimensions.length === 1;
      if (op === 'EQUAL' && !(vector && (p.element === 'BIT' && q.element === 'BIT' ||
        isStringElement(p.element) && isStringElement(q.element)))) return false;
      const limit = p.fillPointer ?? p.totalSize;
      if (limit !== (q.fillPointer ?? q.totalSize)) return false;
      if (!vector && p.dimensions.some((d, i) => d !== q.dimensions[i])) return false;
      if (limit) pending.push({ kind: 'array', left: x, right: y, index: 0, limit });
    }
    const matches = seen.get(x) ?? new Set<Word>();
    matches.add(y);
    seen.set(x, matches);
    if (trials) tentative.push(item);
    return true;
  }

  while (pending.length) {
    if (step(pending.pop()!)) continue;
    // On a hash collision discard the rejected candidate's comparisons.
    // A later candidate can share subobjects with the rejected one.
    for (;;) {
      const marker = pending.pop();
      if (!marker) return false;
      if (Array.isArray(marker) || marker.kind !== 'key') continue;
      trials--;
      while (tentative.length > marker.checkpoint) {
        const [x, y] = tentative.pop()!;
        seen.get(x)!.delete(y);
      }
      if (probe('EQUALP', marker.source, h.get(marker.candidate, NEXT))) break;
    }
  }
  return true;
}
