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
