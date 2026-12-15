import { fault } from './faults.ts';
import type { Word } from './heap.ts';
import type { World } from './world.ts';

/** Ordinary lambda lists and host primitives share leftmost keyword semantics. */
export function parseKeywords(world: World, args: Word[], offset: number, known: Word[], open = false) {
  if ((args.length - offset) % 2) fault('odd number of keyword arguments');
  const pairs = new Map<Word, Word>();
  for (let i = offset; i < args.length; i += 2) {
    if (!pairs.has(args[i])) pairs.set(args[i], args[i + 1]);
  }
  // Parsing an option list must not add names to the package being iterated.
  const allow = world.package('KEYWORD').find('ALLOW-OTHER-KEYS');
  if (!open && (allow === undefined || (pairs.get(allow) ?? world.nil) === world.nil)) {
    for (const key of pairs.keys()) {
      if (key !== allow && !known.includes(key)) fault('unknown keyword argument');
    }
  }
  return pairs;
}
