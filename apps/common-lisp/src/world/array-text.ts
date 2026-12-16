import { arrayInfo, isStringElement, rowMajorRef } from './arrays.ts';
import type { Heap, Word } from './heap.ts';

/** A Lisp string can be displaced, adjustable or shorter than its capacity.
 * Internal text buffers still use Heap.text directly. */
export function stringLength(h: Heap, value: Word): number | undefined {
  const info = arrayInfo(h, value);
  if (info?.dimensions.length === 1 && isStringElement(info.element))
    return info.fillPointer ?? info.totalSize;
}

export const isString = (h: Heap, value: Word) => stringLength(h, value) !== undefined;

export function text(h: Heap, value: Word, start = 0, end?: number): string {
  if (!start && end === undefined && h.kind(value) === 'string') return h.text(value);
  const length = stringLength(h, value);
  if (length === undefined) throw Error('expected a string');
  const limit = end ?? length;
  if (start < 0 || start > limit || limit > length) throw Error('invalid string bounds');
  let result = '';
  for (let i = start; i < limit; i++) result += h.characterValue(rowMajorRef(h, value, i));
  return result;
}
