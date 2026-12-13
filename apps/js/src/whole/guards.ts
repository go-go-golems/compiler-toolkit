import type { BailoutCount } from '../profile.ts';
import type { ForcedBailouts, WholeProgram } from './program.ts';

/** The failed guards a program compiled with countBailouts printed to standard error, as a profile's bailouts; and its
 * standard error without those lines. */
export function bailoutCounts(p: WholeProgram, stderr: string): { bailouts: BailoutCount[]; rest: string } {
  const counts = new Map<string, BailoutCount>();
  const rest: string[] = [];
  for (const line of stderr.split(/(?<=\n)/)) {
    const m = /^ctk-js-bailout (\d+) (\d+)\n?$/.exec(line);
    if (!m) {
      rest.push(line);
      continue;
    }
    const g = p.guards[Number(m[1])];
    if (!g) throw new Error(`bailout of guard ${m[1]}: the program has ${p.guards.length}`);
    const id = `${g.site} ${g.guard} ${g.version ?? 1}`;
    const c = counts.get(id) ?? { ...g, count: 0 };
    c.count += Number(m[2]);
    counts.set(id, c);
  }
  return { bailouts: [...counts.values()], rest: rest.join('') };
}

/** whether forced bailouts make guard number n fail */
export const forcedOf = (f: ForcedBailouts | undefined): ((n: number) => boolean) | null => {
  if (!f) return null;
  if (f === 'all') return () => true;
  return n => {
    let h = (Math.imul(n + 1, 0x9e3779b1) ^ Math.imul(f.seed + 1, 0x85ebca6b)) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
    return (h ^ (h >>> 13)) % 3 === 0;
  };
};
