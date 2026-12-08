// liveness.ts — which locals are live where, in an `rv32` function: a backward dataflow problem on the toolkit's
// solver (tk.std.dataflow over the function's blocks, tk.lattice.sets), cached per revision as a tk.analysis. A local
// is read where an `lget` of it is used (its consumer reads the local's register), and written by `lset`.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';

/** the effect of one value on the set of live locals, backwards: its write kills, the locals its operands read are gen */
export function liveStep(v: AnyValue, live: Set<number>): void {
  if (v.kind === 'lset') live.delete(v.attrs.local);
  for (const a of v.args) if (a.kind === 'lget') live.add(a.attrs.local);
}

export const localLivenessAnalysis = tk.analysis('local-liveness', (fn: any) =>
  tk.std.dataflow(fn, {
    dir: 'backward',
    ...tk.lattice.sets,
    transfer: (block: any, out: Set<number>) => {
      const live = new Set(out);
      const vs = block.values();
      for (let i = vs.length - 1; i >= 0; i--) liveStep(vs[i], live);
      return live;
    },
  }),
);

/** live-in and live-out sets of locals per block */
export const localLiveness = (fn: any): { in(b: unknown): Set<number>; out(b: unknown): Set<number> } =>
  fn.get(localLivenessAnalysis) as any;
