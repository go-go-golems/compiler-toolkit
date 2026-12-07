// opt/unswitch.ts — loop unswitching on mid (CTK-015 phase 4b): a loop that branches on a condition the loop does not
// change becomes two loops, one per outcome, and the preheader branches once between them.
//
// doomgeneric's cmap_to_fb tests `s_Fb.bits_per_pixel == 16` (then `== 32`) for every pixel; once LICM has the load and
// the compare in the preheader (alias.ts's rule for static objects whose address does not escape), the test is
// invariant, and each copy of the loop runs one arm with no test.
//
// A loop qualifies when it has a preheader that jumps to its header, it can be copied (clone.ts: its values used
// outside it reach them through its single exit), it has at most UNSWITCH_MAX values, and a `br` in it tests a value
// defined outside it that is not a constant (constants are simplify's). The copy of the loop (clone.ts) takes the false
// outcome: the preheader branches on the condition to the original's header (true) or the copy's (false), and in each
// loop the branch becomes a jump along its outcome; simplify then removes the arms nothing reaches. At most
// UNSWITCH_PER_FUNCTION loops are unswitched per call (each doubles the code of its loop).

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, Loop } from '@go-go-golems/compiler-toolkit';
import { canClone, cloneLoop, ensurePreheader } from './clone.ts';
import { edgesOf, isConst, jumpAlong, removeUnreachable } from './util.ts';
import type { AnyBlock, AnyFn, V } from './util.ts';

/** loops larger than this (values) are not unswitched */
export const UNSWITCH_MAX = 160;
/** at most this many unswitchings per call */
export const UNSWITCH_PER_FUNCTION = 3;

const size = (L: Loop<AnyBlock>): number => L.body.reduce((n, b) => n + (b.values() as V[]).length, 0);

/** an invariant branch of loop L: the first `br` of the loop (in `order`) on a value from outside it */
function invariantBranch(L: Loop<AnyBlock>, order: readonly AnyBlock[]): V | null {
  const body = new Set(L.body);
  for (const b of order) {
    if (!body.has(b)) continue;
    const t = b.terminator as V | null;
    if (t?.kind !== 'br') continue;
    const c = t.args[0] as V;
    if (isConst(c) || (c.block && body.has(c.block as AnyBlock))) continue;
    const es = edgesOf(t);
    if (es[0]!.block === es[1]!.block) continue;
    return t;
  }
  return null;
}

/** unswitch the loops of fn (see the header); the number unswitched */
export function unswitchFunction(fn: AnyFn): number {
  if (fn.entry.preds.length) return 0;
  let n = 0;
  while (n < UNSWITCH_PER_FUNCTION) {
    const loops = tk.std.loops(fn) as { innermostFirst(): Loop<AnyBlock>[] };
    const rpo0 = (tk.std.depthFirst(fn) as { rpo: AnyBlock[] }).rpo;
    const L = loops.innermostFirst().find(L => size(L) <= UNSWITCH_MAX && invariantBranch(L, rpo0) && canClone(L));
    if (!L) break;
    const t = invariantBranch(L, rpo0)!;
    const P = ensurePreheader(fn, L);
    const { rpo } = tk.std.depthFirst(fn) as { rpo: AnyBlock[] };
    const copy = cloneLoop(fn, L, rpo);
    const c = t.args[0] as V;
    // the preheader chooses: the original loop takes the true outcome, the copy the false one
    const j = P.terminator as V;
    const args = edgesOf(j)[0]!.args;
    (fn.builder(j) as unknown as AnyBuilder).br(c, L.header.to(...args), copy.header.to(...args));
    j.erase();
    const tc = copy.blocks.get(t.block as AnyBlock)!.terminator as V;
    jumpAlong(fn, t, 0);
    jumpAlong(fn, tc, 1);
    removeUnreachable(fn);
    n++;
  }
  return n;
}
