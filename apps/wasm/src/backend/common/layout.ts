// layout.ts — block order and the frame skeleton, target-independently.
//
// Block order: reverse postorder (a block after its dominating predecessors, a loop body after its header), with cold
// blocks (those that only trap) moved to the end, so the likely successor of a conditional branch is usually the
// next block. The emitter then inverts a branch whose taken target is the next block and drops a jump to it.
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
  return [...hot, ...order.filter(b => b !== fn.entry && cold(b))];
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
