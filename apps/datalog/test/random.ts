// Small random programs over three input and three derived relations.
import type { Value } from '../src/index.ts';

/** mulberry32. (seed * 1103515245 + 12345 in doubles loses low bits, and soon repeats 10,466 numbers.) */
export function numbers(seed: number): () => number {
  return () => {
    seed = seed + 0x6d2b79f5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 2 ** 32;
  };
}

export function random(seed: number) {
  const next = numbers(seed);
  const int = (n: number) => Math.floor(next() * n), pick = <T>(xs: readonly T[]): T => xs[int(xs.length)];
  const list = <T>(n: number, f: () => T): T[] => Array.from({ length: n }, f);
  function program() {
    const arity: Record<string, number> = { e: 2, f: 1, g: 3, p: 1 + int(3), q: 1 + int(3), s: 1 + int(2) };
    const constants = ['a', 'b', 'c', 'd'].slice(0, 2 + int(3)), names = Object.keys(arity), lines: string[] = [];
    for (const n of ['e', 'f', 'g']) for (const row of list(1 + int(6), () => list(arity[n], () => pick(constants)))) lines.push(`${n}(${row}).`);
    for (const n of ['p', 'q', 's']) for (let k = 1 + int(3); k > 0;) {
      const body = list(1 + int(3), () => { const m = pick(names); return `${m}(${list(arity[m], () => next() < .85 ? pick(['X', 'Y', 'Z', 'U']) : pick(constants))})`; });
      const seen = [...new Set(body.join().match(/\b[XYZU]\b/g) ?? [])];
      if (!seen.length) continue;
      lines.push(`${n}(${list(arity[n], () => next() < .9 ? pick(seen) : pick(constants))}) :- ${body.join(', ')}.`);
      k--;
    }
    return { source: lines.join('\n'), arity, constants };
  }
  /** Rows for the three input relations: known constants, new ones, a number and a text. */
  function batch(constants: readonly string[], rows = 3) {
    const values: Value[] = [...constants, ...constants, 'new', 7n, { text: 'a' }];
    return list(1 + int(rows), () => { const [name, arity] = pick([['e', 2], ['f', 1], ['g', 3]] as const); return { name, row: list(arity, () => pick(values)) }; });
  }
  return { next, int, pick, list, program, batch };
}
