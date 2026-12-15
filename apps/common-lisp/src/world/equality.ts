import { equalNumbers, numeric } from './arithmetic.ts';
import { arrayInfo, rowMajorRef } from './arrays.ts';
import { upcase } from './strings.ts';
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

/** The worklist holds one cursor per open array. A pair of identities is
 * sufficient to break cycles even when sharing differs between operands. */
export function equal(h: Heap, op: 'EQUAL' | 'EQUALP' | 'TREE-EQUAL', a: Word, b: Word): boolean {
  type Work = [Word, Word] | { left: Word; right: Word; index: number; limit: number };
  const pending: Work[] = [[a, b]], seen = new Map<Word, Set<Word>>();
  while (pending.length) {
    const item = pending.pop()!;
    if (!Array.isArray(item)) {
      const { left, right, index } = item;
      if (++item.index < item.limit) pending.push(item);
      pending.push([rowMajorRef(h, left, index), rowMajorRef(h, right, index)]);
      continue;
    }
    const [x, y] = item;
    if (eql(h, x, y)) continue;
    const left = h.kind(x), right = h.kind(y);
    if (op === 'EQUALP') {
      if (numeric(left) && numeric(right)) {
        if (!equalNumbers(h, x, y)) return false;
        continue;
      }
      if (left === 'character' && right === 'character') {
        if (upcase(h.characterValue(x)) !== upcase(h.characterValue(y))) return false;
        continue;
      }
    }
    if (seen.get(x)?.has(y)) continue;
    if (left === 'pair' && right === 'pair') {
      pending.push([h.get(x, 1), h.get(y, 1)], [h.get(x, 0), h.get(y, 0)]);
    } else {
      if (op === 'TREE-EQUAL') return false;
      const p = arrayInfo(h, x), q = arrayInfo(h, y);
      if (!p || !q || p.dimensions.length !== q.dimensions.length) return false;
      const vector = p.dimensions.length === 1;
      if (op === 'EQUAL' && (!vector || p.element !== q.element ||
        (p.element !== 'CHARACTER' && p.element !== 'BIT'))) return false;
      const limit = p.fillPointer ?? p.totalSize;
      if (limit !== (q.fillPointer ?? q.totalSize)) return false;
      if (!vector && p.dimensions.some((d, i) => d !== q.dimensions[i])) return false;
      if (limit) pending.push({ left: x, right: y, index: 0, limit });
    }
    const matches = seen.get(x) ?? new Set<Word>();
    matches.add(y);
    seen.set(x, matches);
  }
  return true;
}
