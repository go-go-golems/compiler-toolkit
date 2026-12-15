import { NIL } from '../atoms.ts';
import { typeFault } from './faults.ts';
import type { Heap, Word } from './heap.ts';
import type { World } from './world.ts';

/** Arguments belong to the caller. Each cons protects its own new tail during allocation. */
export function list(heap: Heap, words: readonly Word[], tail: Word = NIL): Word {
  for (let i = words.length - 1; i >= 0; i--) tail = heap.cons(words[i], tail);
  return tail;
}

export function spine(heap: Heap, value: Word) {
  const cells: Word[] = [], seen = new Set<Word>();
  while (heap.kind(value) === 'pair') {
    if (seen.has(value)) return { cells, tail: value, circular: true };
    seen.add(value);
    cells.push(value);
    value = heap.get(value, 1);
  }
  return { cells, tail: value, circular: false };
}

export function nconc(h: Heap, args: Word[]): Word {
  let result = NIL, last = NIL;
  for (const [i, x] of args.entries()) {
    if (last === NIL) result = x;
    else h.set(last, 1, x);
    if (i + 1 === args.length || x === NIL) continue;
    const { cells, circular } = spine(h, x);
    if (!cells.length || circular) throw Error('expected a finite list in NCONC');
    last = cells[cells.length - 1];
  }
  return result;
}

/** Proper-list arguments for APPLY, VALUES-LIST and sequence operations. */
export function unpack(world: World, value: Word): Word[] {
  const heap = world.heap;
  const { cells, tail } = spine(heap, value);
  if (tail !== NIL) typeFault(world, tail, 'LIST', 'expected a proper list');
  return cells.map(cell => heap.get(cell, 0));
}
