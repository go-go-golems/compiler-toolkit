// 04-clamp-clamp.ts: for how many limits is the rule clamp-clamp wrong, as the toolkit's guide had it and as it is now?
// From the root: node --conditions=ctk-source ttmp/2026/12/22/CTK-MEANING-001*/scripts/04-clamp-clamp.ts
import { tk } from '@go-go-golems/compiler-toolkit';
import { compare, means } from '@go-go-golems/ctk-meaning';

interface Limits {
  lo: number;
  hi: number;
}
const R: any = tk.ir('r').use(tk.frag.cfg).op('clamp', means({ args: 1, attrs: { lo: 'i32', hi: 'i32' } }, ({ i32 }: any, [x]: any, { lo, hi }: any) => i32.max_s(lo, i32.min_s(x, hi))));
const NUMBERS = [-(2 ** 31), -7, 0, 1, 5, 10, 20, 30, 2 ** 31 - 1];
const all: Limits[] = NUMBERS.flatMap(lo => NUMBERS.filter(hi => lo <= hi).map(hi => ({ lo, hi })));
const fn = (...clamps: Limits[]): any => R.module().fn('f', ['x'], (b: any, x: any) => b.ret(clamps.reduce((v, limits) => b.clamp(v, limits), x)));
const rules: Record<string, (inner: Limits, outer: Limits) => Limits> = {
  'larger lo, smaller hi': (i, o) => ({ lo: Math.max(o.lo, i.lo), hi: Math.min(o.hi, i.hi) }),
  'inner limits through the outer clamp': (i, o) => ({ lo: Math.max(o.lo, Math.min(i.lo, o.hi)), hi: Math.max(o.lo, Math.min(i.hi, o.hi)) }),
};
for (const [name, merge] of Object.entries(rules)) {
  const count: Record<string, number> = { equal: 0, different: 0, unknown: 0 }, where: Record<string, number> = {};
  for (const inner of all)
    for (const outer of all) {
      const { verdict } = compare(fn(inner, outer), fn(merge(inner, outer)));
      count[verdict]++;
      if (verdict === 'different') {
        const place = inner.lo > outer.hi ? 'inner above outer' : inner.hi < outer.lo ? 'inner below outer' : 'overlapping';
        where[place] = (where[place] ?? 0) + 1;
      }
    }
  console.log(`${name}: ${JSON.stringify(count)} of ${all.length ** 2} choices of limits; wrong where: ${JSON.stringify(where)}`);
}
