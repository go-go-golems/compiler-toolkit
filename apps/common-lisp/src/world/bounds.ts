import { typeFault } from './faults.ts';
import type { Word, WordKind } from './heap.ts';
import { list } from './list.ts';
import type { World } from './world.ts';

export const integer = (kind: WordKind) => kind === 'fixnum' || kind === 'integer';

export function integerValue(w: World, x: Word): bigint {
  if (!integer(w.heap.kind(x))) typeFault(w, x, 'INTEGER', 'expected an integer');
  return w.heap.integerValue(x);
}

export function indexFault(world: World, index: Word, length: number): never {
  const { heap } = world;
  const type = length ? list(heap, [world.cl('INTEGER'), 0n, heap.integer(BigInt(length - 1))]) : world.nil;
  typeFault(world, index, type, 'sequence index out of bounds');
}

export function index(w: World, x: Word, limit: number): number {
  const n = integerValue(w, x);
  if (n < 0n || n >= BigInt(limit)) indexFault(w, x, limit);
  return Number(n);
}
