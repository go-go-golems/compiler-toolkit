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
// The rule is general: a pure value whose uses are all in one successor of its block that has no other predecessor
// moves there, before its first use. That block runs at most as often as the value's block (only when control takes
// that edge), and the value's operands, defined in or above that block, dominate it. An induction value passed both
// on a back edge and on other edges out of the latch (quicksort's insertion sort passes the new j to the header and to
// the exit) moves to the back edge and a copy of it to each other edge: every path runs one of them. Only arithmetic that
// reads registers alone moves: no loads (a store after the value could change what they read), no native addresses
// (a call after the value can move s11), no tied or effectful ops. Repeated, so that chains move together.
//
// The edge blocks are made first (common/edges.ts' splitCriticalEdges, which module.ts runs before allocation
// anyway): a back edge from a conditional branch is a critical edge, and its block is where the increment goes.

import type { AnyBuilder, AnyValue, Block, Fn } from '@go-go-golems/compiler-toolkit';
import { tk } from '@go-go-golems/compiler-toolkit';
import { splitCriticalEdges } from '../common/edges.ts';

type V = AnyValue;
type AnyBlock = Block<any>;

const PURE: ReadonlySet<string> = new Set([
  'li', 'fli', 'alu', 'alui', 'un', 'rot', 'roti', 'setcc', 'setcci',
  'fop', 'fsqrt', 'fcmp', 'fcvtsw', 'fmvxw', 'fmvwx',
]);

/** a copy of v (same op, operands and attributes) at b */
function clone(b: AnyBuilder, v: V): V {
  const names = v.op.attrNames as string[];
  const attrs: Record<string, unknown> = {};
  for (const n of names) if ((v.attrs as Record<string, unknown>)[n] !== undefined) attrs[n] = (v.attrs as Record<string, unknown>)[n];
  return names.length ? (b as any)[v.kind](...(v.args as V[]), attrs) : (b as any)[v.kind](...(v.args as V[]));
}

/** Sink fn's pure values into the successor that uses them (see the file's header); returns the number moved. */
export function sinkValues(fn: Fn<any>): number {
  let moved = 0;
  splitCriticalEdges(fn);
  let dom: ReturnType<typeof tk.std.dominators> | undefined;
  for (let changed = true; changed; ) {
    changed = false;
    for (const b of fn.blocks as AnyBlock[]) {
      const vs = b.values() as V[];
      for (let k = vs.length - 1; k >= 0; k--) {
        const v = vs[k]!;
        if (!PURE.has(v.kind) || tk.regs.has(v)) continue;
        const uses = v.uses as V[];
        if (!uses.length) continue;
        const Us = [...new Set(uses.map(u => u.block as AnyBlock))];
        if (Us.some(U => U === b || (U.preds as AnyBlock[]).length !== 1 || (U.preds as AnyBlock[])[0] !== b)) continue;
        // copies only for an induction value that would cost a move: passed on edges alone, one of them a back edge
        // (to a block that dominates b) whose parameter it is made from, that parameter read again after it in b.
        // Elsewhere a copy would only fill an edge block that could have stayed empty (and cost a jump)
        if (Us.length > 1) {
          if (v.kind !== 'alui' && v.kind !== 'alu') continue;
          if (!uses.every(u => u.kind === 'jump' && (u.args as V[]).slice((u.own as V[]).length).includes(v))) continue;
          dom ??= tk.std.dominators(fn);
          const after = vs.slice(k + 1);
          const back = uses.some(u => {
            const H = (u.targets as AnyBlock[])[0]!;
            if (!dom!.dominates(H, b)) return false;
            const params = (H.values() as V[]).filter(x => x.kind === 'arg');
            return (v.args as V[]).some(a => params.includes(a) && after.some(w => (w.args as V[]).includes(a)));
          });
          if (!back) continue;
        }
        // one copy per successor (each path runs one); the first successor gets v itself
        for (const U of Us.slice(1)) {
          const mine = uses.filter(u => u.block === U);
          const first = (U.values() as V[]).find(x => mine.includes(x))!;
          const c = clone(fn.builder(first) as unknown as AnyBuilder, v);
          for (const u of mine) (u.args as V[]).forEach((a, i) => a === v && u.setArg(i, c));
        }
        const U = Us[0]!;
        const first = (U.values() as V[]).find(x => (v.uses as V[]).includes(x))!;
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
  .doc({ summary: 'pure values moved into the single-predecessor successor that holds all their uses' })
  .run(fn => void sinkValues(fn as Fn<any>));
