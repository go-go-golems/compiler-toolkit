// rv32/wrapsplit.ts — the live ranges of entry-block values split at the entry's branch, so that a path without calls
// runs without a frame (emit.ts's shrink-wrapping). On the RV32 machine IR, after selection, before allocation
// (CTK-007 R5).
//
// A recursion's entry block computes values that both its base case and its recursive case read: binary_trees'
// bottom_up allocates the node in the entry and stores through it on both paths; check() loads node->left in the entry
// and branches on it. On the recursive path these values live across calls, so the allocator gives them callee-saved
// registers, and the base case, which reads them too, then needs the frame (stack check, saves, restores) to return.
//
// The pass splits such a value v for every successor S of the entry from which a call is reachable: a `split` of v at
// the top of S (a copy that the allocator does not coalesce, so v and its copy get registers of their own), and the
// uses of v in the blocks S dominates read the copy. A constant is made again there instead. v then lives only in the
// entry and on the call-free paths and gets a caller-saved register; the copy lives across the calls. The cost is a
// move on the recursive path, after its prologue. When S has other predecessors (a loop header), the edge from the
// entry gets a block of its own, which then dominates S's part of the function.
//
// Only when the entry itself needs no frame and some successor of the entry leads, without a call, to a return:
// otherwise no path can run without the frame and the copies would only cost. A value is split only when it lives
// across a call on S's side (a use in another block than S, or in S after a call); otherwise its range already ends
// before the first call. An edge's argument counts as living across (the parameter it becomes is coalesced with it
// when it can). Exact: the copy holds v's value.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block, Fn } from '@go-go-golems/compiler-toolkit';
import { clsOf } from './ir.ts';

type V = AnyValue;
type AnyBlock = Block<any>;
interface EdgeOf {
  block: AnyBlock;
  args: V[];
}

const CALLS: ReadonlySet<string> = new Set(['call', 'calli', 'callr']);
/** ops that need the frame wherever they are (emit.ts's FRAME_OPS before spilling) */
const FRAME_OPS: ReadonlySet<string> = new Set(['call', 'calli', 'callr', 'outarg', 'resload', 'resreg', 'retstore', 'ldarg']);
/** values that are made again at the top of S instead of copied */
const REMAT: ReadonlySet<string> = new Set(['li', 'ctxaddr']);

/** Split the live ranges of fn's entry values at its branch; returns the number of values split. */
export function splitEntryRanges(fn: Fn<any>): number {
  const entry = fn.entry as AnyBlock;
  const succs = (b: AnyBlock): AnyBlock[] => b.succs as AnyBlock[];
  const hasCall = (b: AnyBlock) => (b.values() as V[]).some(v => CALLS.has(v.kind));
  const needs = (b: AnyBlock) => (b.values() as V[]).some(v => FRAME_OPS.has(v.kind));
  const t = entry.terminator as V | null;
  if (!t || !t.targets || t.targets.length < 2 || needs(entry)) return 0;
  // blocks from which a call (or another frame op) is reachable
  const reach = new Set<AnyBlock>((fn.blocks as AnyBlock[]).filter(needs));
  for (let changed = true; changed; ) {
    changed = false;
    for (const b of fn.blocks as AnyBlock[]) if (!reach.has(b) && succs(b).some(s => reach.has(s))) (reach.add(b), (changed = true));
  }
  // a frameless path must exist: a successor of the entry from which no call is reachable and that returns
  const returns = (b0: AnyBlock): boolean => {
    const seen = new Set<AnyBlock>();
    const work = [b0];
    while (work.length) {
      const b = work.pop()!;
      if (seen.has(b)) continue;
      seen.add(b);
      if ((b.terminator as V | null)?.kind === 'ret') return true;
      work.push(...succs(b));
    }
    return false;
  };
  const targets = t.targets as AnyBlock[];
  if (!targets.some(s => !reach.has(s) && returns(s))) return 0;
  const framedSuccs = [...new Set(targets.filter(s => reach.has(s)))];
  if (!framedSuccs.length || targets.filter(s => framedSuccs.includes(s)).length !== framedSuccs.length) return 0; // an edge pair to one block
  // a block of its own on an edge into a successor with other predecessors (its arguments passed on)
  const heads: AnyBlock[] = framedSuccs.map(s => {
    if ((s.preds as AnyBlock[]).length === 1) return s;
    const k = targets.indexOf(s);
    const e = (t.edges as EdgeOf[])[k];
    const mid = fn.addBlock(`${entry.name}.${s.name}`, { after: entry });
    (fn.builder(mid) as unknown as AnyBuilder).jump(s.to(...e.args));
    t.setEdge(k, mid.to());
    return mid;
  });
  const dom = tk.std.dominators(fn);
  let n = 0;
  for (const v of [...(entry.values() as V[])]) {
    if (v.op.terminator || v.kind === 'arg' || !clsOf(v) || tk.regs.has(v)) continue;
    // every use outside the entry must be on one side of the branch (a join after both sides keeps v alive anyway)
    const outside = (v.uses as V[]).filter(u => u.block !== entry);
    if (!outside.length) continue;
    const sideOf = (u: V): AnyBlock | null => [...heads, ...targets].find(h => dom.dominates(h, u.block!)) ?? null;
    if (outside.some(u => sideOf(u) === null)) continue;
    for (const h of heads) {
      const mine = outside.filter(u => dom.dominates(h, u.block!));
      if (!mine.length) continue;
      // lives across a call on this side: a use in another block, in h after a call, or as an edge's argument (a
      // block parameter, which the allocator coalesces with v when it can)
      const hv = h.values() as V[];
      const firstCall = hv.findIndex(x => CALLS.has(x.kind));
      const edgeArg = (u: V) => u.op.terminator && (u.args as V[]).slice((u.own as V[]).length).includes(v);
      const across = mine.some(u => u.block !== h || edgeArg(u) || (firstCall >= 0 && hv.indexOf(u) > firstCall));
      if (!across) continue;
      const at = hv.find(x => x.kind !== 'arg');
      const b = (at ? fn.builder(at) : fn.builder(h)) as unknown as AnyBuilder;
      const c: V = REMAT.has(v.kind) ? (b as any)[v.kind]({ ...v.attrs }) : (b as any).split(v);
      for (const u of mine) (u.args as V[]).forEach((a, i) => a === v && u.setArg(i, c));
      n++;
    }
  }
  return n;
}

export const wrapSplit = tk
  .pass('rv32-wrap-split')
  .doc({ summary: 'entry values split at the entry branch, so that a call-free path needs no frame' })
  .run(fn => void splitEntryRanges(fn as Fn<any>));
