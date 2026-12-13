// opt/unroll.ts — unrolling counted loops of one block, in mid (target-independent).
//
// A loop of one block whose header runs exactly T times per entry (ranges.ts: an induction variable with an exact
// trip count) is unrolled by the largest k of 8, 4, 2 that divides T, as long as the k copies stay small (MAX_VALUES),
// the block is not large itself (MAX_BODY: a large body gains little from fewer branches, and the allocator spilled
// more in chacha20's double round unrolled twice: 93 stack accesses per two rounds instead of 70), and the loop runs
// at least MIN_TRIPS times (chacha20's 8-word keystream loop, unrolled fully, made the allocator spill more in the
// double round of the same function: 47 stack accesses instead of 35).
// The block jumps to a copy of itself, that one to the next copy, and so on; the last copy's branch goes back to the
// block or leaves the loop. The exit tests of the first k - 1 blocks are dropped: they would not leave, since the loop
// leaves after a multiple of k iterations. Values of the loop used after it are taken from the last copy (cloneLoop
// makes them parameters of the exit block).
//
// What it buys: the copies of a loop's carried values (sha256's rotation of a..h, a value one iteration passes to the
// next) become renamings that the register allocator coalesces, and the counter and branch run once per k iterations.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block, Fn, Loop } from '@go-go-golems/compiler-toolkit';
import { analyzeRanges } from './ranges.ts';
import { canClone, cloneLoop } from './clone.ts';
import { vectorBodies } from './vectorize.ts';

type V = AnyValue;
type AnyBlock = Block<any>;
interface EdgeOf {
  block: AnyBlock;
  args: V[];
}

/** at most this many values in the unrolled loop (all copies) */
export const MAX_VALUES = 320;
/** a loop of more values than this is not unrolled */
export const MAX_BODY = 64;
/** a loop that runs fewer times than this per entry is not unrolled */
export const MIN_TRIPS = 16;
const FACTORS = [8, 4, 2];

/** the unroll factor for a loop of n values that runs exactly T times per entry, or 0 */
export function unrollFactor(T: number, n: number): number {
  if (n > MAX_BODY || T < MIN_TRIPS) return 0;
  return FACTORS.find(k => T % k === 0 && k * n <= MAX_VALUES) ?? 0;
}

/** unroll one loop of fn that qualifies (not one in `tried`); whether it did */
function unrollOne(fn: Fn<any>, tried: Set<AnyBlock>): boolean {
  const R = analyzeRanges(fn);
  const { rpo } = tk.std.depthFirst(fn);
  for (const L of R.loops.all as Loop<AnyBlock>[]) {
    const H = L.header;
    if (tried.has(H) || L.body.length !== 1 || vectorBodies.has(H)) continue;
    tried.add(H);
    const t = H.terminator as V | null;
    if (!t || t.kind !== 'br') continue;
    const edges = t.edges as EdgeOf[];
    const back = edges.findIndex(e => e.block === H);
    if (back < 0 || edges[1 - back].block === H) continue;
    const iv = (H.params as V[]).map(p => R.induction(p)).find(x => x?.exact);
    if (!iv) continue;
    const k = unrollFactor(iv.trips, [...(H.values() as V[])].length);
    if (!k || !canClone(L)) continue;
    // k - 1 copies of the block, each a loop of its own until rewired
    const copies: AnyBlock[] = [];
    for (let i = 1; i < k; i++) copies.push(cloneLoop(fn, L, rpo).header);
    // H → copy 1 → … → copy k-1 → H (or out): jumps with the back edge's arguments
    const chain = [H, ...copies];
    chain.forEach((b, i) => {
      const bt = b.terminator as V;
      const args = (bt.edges as EdgeOf[])[back].args;
      if (i === chain.length - 1) return void bt.setEdge(back, H.to(...args));
      (fn.builder(bt) as unknown as AnyBuilder).jump(chain[i + 1].to(...args));
      bt.erase();
    });
    return true;
  }
  return false;
}

export const unrollLoops = tk
  .pass('unroll-loops')
  .doc({ summary: 'loops of one block with an exact trip count run k copies of their block per iteration (k = 8, 4 or 2 dividing it)' })
  .run(fn => {
    const tried = new Set<AnyBlock>();
    for (let n = 0; n < 64 && unrollOne(fn as Fn<any>, tried); n++);
  });
