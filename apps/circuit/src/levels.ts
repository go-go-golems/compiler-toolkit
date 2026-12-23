// levels.ts — where each value is computed. One walk: a value's
// rate is the highest rate among its arguments, and a value at the
// rate of a guess that Newton's loop itself does not need moves to
// after the loop.

import { rootsOf } from './kernel.ts';
import type { Kernel } from './kernel.ts';
import type { V } from './ir.ts';

/**
 * in the order they run: once per block, once per point, once per
 * try, once when the tries agree
 */
export const LEVELS = ['knob', 'point', 'try', 'after'] as const;

export type Level = 0 | 1 | 2 | 3;
const OF: Record<string, Level> = {
  const: 0, bool: 0, knob: 0, input: 1, state: 1, s: 1, guess: 2,
};

/** ops that become instructions; the leaves are reads */
export const isWork = (v: V): boolean =>
  v.hasResult && v.args.length > 0;

export interface Plan {
  level: Map<V, Level>;
  values: V[];
  counts: [number, number, number, number];
  flops: number;
}

export function plan(k: Kernel): Plan {
  const fn = k.mod.fn(k.fn);
  const values = (fn.values() as V[]).filter((v) => v.hasResult);
  const level = new Map<V, Level>();
  for (const v of values)
    level.set(
      v,
      OF[v.kind]
        ?? (Math.max(
          0,
          ...v.args.map((a: V) => level.get(a)!)
        ) as Level)
    );
  const r = rootsOf(k);
  const inside = new Set<V>();
  const walk = (v: V) => {
    if (!inside.has(v)) {
      inside.add(v);
      v.args.forEach(walk);
    }
  };
  if (r.done) {
    walk(r.done);
    r.guess.forEach(walk);
  }
  for (const v of values)
    if (level.get(v) === 2 && !inside.has(v)) level.set(v, 3);
  const counts: [number, number, number, number] = [0, 0, 0, 0];
  for (const v of values) if (isWork(v)) counts[level.get(v)!]++;
  return { level, values, counts, flops: counts[1] + counts[3] };
}
