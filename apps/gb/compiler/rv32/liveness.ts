// liveness.ts — which virtual registers are live into and out of each machine block, for the allocator.
//
// From the book's lib/hir/flow.js liveness (see NOTICE), solved by the toolkit's dataflow solver with its set lattice
// instead of the book's vendored one. Every block counts, reachable or not: the solver walks from a root that comes
// before the entry and before every block no path reaches, and carries nothing into a real block. (The book joined
// those blocks to the entry by edges that carried nothing; the result is the same.) Liveness is the least fixed
// point, so it does not depend on the solver's visiting order; the allocator sorts what it builds from it.
//
//   liveness({ blocks: [{ uses: Set, defs: Set, succ: [index] }], entry = 0 }) -> { in: [Set], out: [Set] }
import { tk } from '@go-go-golems/compiler-toolkit';
import type { Reg } from './isa.ts';

/** a block for liveness: the registers it reads before writing (uses), writes (defs), its successors' indices */
export interface LiveBlock { uses: Set<Reg>; defs: Set<Reg>; succ: number[] }
export interface Liveness { in: Set<Reg>[]; out: Set<Reg>[] }

export function liveness(graph: { blocks: LiveBlock[]; entry?: number }): Liveness {
  const blocks = graph.blocks;
  const entry = graph.entry ?? 0;
  const seen = new Set([entry]);
  const work = [entry];
  while (work.length)
    for (const s of blocks[work.pop()!].succ)
      if (!seen.has(s)) {
        seen.add(s);
        work.push(s);
      }
  const root = blocks.length;
  const rootSucc = [entry, ...blocks.keys()].filter((k, i) => i === 0 || !seen.has(k));
  const sol = tk.std.dataflow(
    { nodes: [...blocks.keys(), root], entry: root, succ: (k: number) => (k === root ? rootSucc : blocks[k].succ) },
    {
      dir: 'backward',
      ...tk.lattice.sets,
      transfer: (k: number, out: Set<Reg>) => {
        if (k === root) return new Set();
        const inn = new Set(blocks[k].uses);
        for (const r of out) if (!blocks[k].defs.has(r)) inn.add(r);
        return inn;
      },
      max: 100_000 + 256 * blocks.length,
    },
  );
  const empty = new Set<Reg>();
  return {
    in: blocks.map((_, k) => sol.in(k) ?? empty),
    out: blocks.map((_, k) => sol.out(k) ?? empty),
  };
}
