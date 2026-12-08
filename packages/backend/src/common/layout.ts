// layout.ts — block order and the frame skeleton, target-independently.
//
// Block order: reverse postorder (a block after its dominating predecessors, a loop body after its header), with cold
// blocks (those that only trap) moved to the end, so the likely successor of a conditional branch is usually the
// next block. The emitter then inverts a branch whose taken target is the next block and drops a jump to it.
// A loop whose back edge leaves a conditional branch through a block of its own (a split edge with the copies of the
// loop's parameters) gets that block just before the header: the loop then takes one branch per iteration (to that
// block, which falls into the header) instead of two (to it, and its jump back); the block before the header jumps
// over it once per entry into the loop.
//
// The frame: saved registers, spill slots and the outgoing argument area, with the stack pointer aligned at calls.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { Block, Fn } from '@go-go-golems/compiler-toolkit';

type AnyFn = Fn<any>;
type AnyBlock = Block<any>;

/** the order to emit a function's blocks in: reverse postorder, cold blocks last, the entry first */
export function layoutBlocks(fn: AnyFn, cold: (b: AnyBlock) => boolean): AnyBlock[] {
  const { rpo } = tk.std.depthFirst(fn);
  const reached = new Set(rpo);
  const order = [...rpo, ...fn.blocks.filter(b => !reached.has(b))];
  const hot = order.filter(b => b === fn.entry || !cold(b));
  const out = [...hot, ...order.filter(b => b !== fn.entry && cold(b))];
  for (const L of tk.std.loops(fn).all) {
    if (L.header === fn.entry || L.latches.length !== 1) continue;
    const B = L.latches[0] as AnyBlock;
    const t = B.terminator as { targets: AnyBlock[] | null } | null;
    if (B === L.header || t?.targets?.length !== 1 || B.preds.length !== 1) continue;
    const pt = (B.preds[0] as AnyBlock).terminator as { targets: AnyBlock[] | null } | null;
    if ((pt?.targets?.length ?? 0) < 2) continue;
    out.splice(out.indexOf(B), 1);
    out.splice(out.indexOf(L.header as AnyBlock), 0, B);
  }
  return out;
}

/**
 * The blocks of an emitted order that start a loop: for each loop, the first of its blocks in `order` (its header, or
 * the latch block layoutBlocks put before it), unless that is the entry, which the function's own alignment covers.
 * The emitters align these (CTK-015 phase 4b): without it a hot loop's position relative to the fetch and decode
 * windows is luck, and moving sieve's kernel by one function changed its time by 1.43x (log/06, Step 6).
 */
export function loopTops(fn: AnyFn, order: readonly AnyBlock[]): Set<AnyBlock> {
  const index = new Map(order.map((b, i) => [b, i]));
  const tops = new Set<AnyBlock>();
  for (const L of tk.std.loops(fn).all) {
    let top = -1;
    for (const b of L.body as AnyBlock[]) {
      const i = index.get(b);
      if (i !== undefined && (top < 0 || i < top)) top = i;
    }
    if (top > 0) tops.add(order[top]!);
  }
  return tops;
}

export interface FrameSpec {
  /** bytes the call instruction pushed (the return address) */
  returnAddress: number;
  /** callee-saved registers the function saves, each `wordBytes` wide, pushed below the return address */
  saved: number;
  wordBytes: number;
  /** spill slots, each `wordBytes` wide */
  slots: number;
  /** bytes of other areas: outgoing stack arguments and result areas, at the bottom of the frame */
  outgoing: number;
  /** extra areas in the middle (e.g. results of calls), in bytes */
  locals: number;
  /** stack alignment at a call */
  align: number;
  /** whether the function makes calls (a leaf need not align) */
  calls: boolean;
}

/** offsets from the stack pointer after the prologue */
export interface Frame {
  /** bytes subtracted from the stack pointer after the saves */
  size: number;
  /** where spill slot i is: slotBase + i * wordBytes */
  slotBase: number;
  /** where the middle area starts */
  localsBase: number;
  /** where the incoming stack arguments start (the first one) */
  incoming: number;
}

export function layoutFrame(s: FrameSpec): Frame {
  let size = s.outgoing + s.locals + s.slots * s.wordBytes;
  const pushed = s.returnAddress + s.saved * s.wordBytes;
  if (s.calls || size) {
    const total = pushed + size;
    const pad = (s.align - (total % s.align)) % s.align;
    size += pad;
  }
  return {
    size,
    localsBase: s.outgoing,
    slotBase: s.outgoing + s.locals,
    incoming: size + pushed,
  };
}
