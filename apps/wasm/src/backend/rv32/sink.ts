// rv32/sink.ts — pure values sunk into the single-predecessor successor that holds all their uses (CTK-007 R5). On the
// RV32 machine IR, after selection, before scheduling.
//
// A loop's next induction value is computed in the latch and passed to the header on the back edge: `n = addi p, 1;
// brc p, j, "lt", L.L(), exit()` with the edge block `L.L: jump L(n, …)`. When the latch still reads p after n's
// definition (here the branch compares p), p and n are live together, the allocator cannot give them one register,
// and the edge block becomes `mv p, n` on every iteration (fannkuch's flip loop, quicksort's insertion sort). Moved into
// the edge block, n is defined after p's last use and coalesces with p: `addi p, p, 1` there, one instruction instead
// of two.
//
// The rule is general: a pure value whose uses are all in one block U, where U is a successor whose only predecessor is
// the value's block, moves to U, before its first use there. U runs at most as often as the value's block (only when
// control takes that edge), and the value's operands, defined in or above that block, dominate U. Only arithmetic that
// reads registers alone moves: no loads (a store after the value could change what they read), no native addresses
// (a call after the value can move s11), no tied or effectful ops. Repeated, so that chains move together.
//
// The edge blocks are made first (backend/common/edges.ts' splitCriticalEdges, which module.ts runs before allocation
// anyway): a back edge from a conditional branch is a critical edge, and its block is where the increment goes.

import type { AnyValue, Block, Fn } from '@go-go-golems/compiler-toolkit';
import { tk } from '@go-go-golems/compiler-toolkit';
import { splitCriticalEdges } from '../common/edges.ts';

type V = AnyValue;
type AnyBlock = Block<any>;

const PURE: ReadonlySet<string> = new Set([
  'li', 'fli', 'alu', 'alui', 'un', 'rot', 'roti', 'setcc', 'setcci',
  'fop', 'fsqrt', 'fcmp', 'fcvtsw', 'fmvxw', 'fmvwx',
]);

/** Sink fn's pure values into the successor that uses them (see the file's header); returns the number moved. */
export function sinkValues(fn: Fn<any>): number {
  let moved = 0;
  splitCriticalEdges(fn);
  for (let changed = true; changed; ) {
    changed = false;
    for (const b of fn.blocks as AnyBlock[]) {
      const vs = b.values() as V[];
      for (let k = vs.length - 1; k >= 0; k--) {
        const v = vs[k]!;
        if (!PURE.has(v.kind) || tk.regs.has(v)) continue;
        const uses = v.uses as V[];
        if (!uses.length) continue;
        const U = uses[0]!.block as AnyBlock;
        if (U === b || uses.some(u => u.block !== U)) continue;
        const preds = U.preds as AnyBlock[];
        if (preds.length !== 1 || preds[0] !== b) continue;
        const inU = U.values() as V[];
        const first = inU.find(x => uses.includes(x))!;
        v.moveTo(U, { before: first });
        moved++;
        changed = true;
      }
    }
  }
  return moved;
}

export const sink = tk
  .pass('rv32-sink')
  .about('pure values moved into the single-predecessor successor that holds all their uses')
  .run(fn => void sinkValues(fn as Fn<any>));
