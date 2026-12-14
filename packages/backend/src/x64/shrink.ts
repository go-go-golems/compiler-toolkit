// x64/shrink.ts — shrink-wrapping (CTK-015 phase 4b): a function whose entry block branches to an early exit (fib's
// `k < 2 ? k : …`) saves its callee-saved registers and makes its frame only on the path that needs them.
//
// Two parts, around register allocation:
//   - before it, `splitEntry`: when the entry block ends in a two-way branch to a short exit region (blocks that make
//     no call and end in returns, reached from nothing else) and to a block P whose only predecessor is the entry,
//     every value of the entry block that blocks other than the entry and the exit region read gets a `split` (a
//     register copy that is no coalescing candidate) at P's start, read there instead. The entry's values then live
//     only in the entry and the exit, across no call, and get caller-saved registers; the copies, which do cross the
//     calls, get the callee-saved ones.
//   - after it, `prologueBlock`: the block the emitter puts the prologue at, P, when no block outside the region P
//     reaches needs the frame (a callee-saved register, a spill slot, a call, a stack argument) and that region
//     reaches nothing outside itself; otherwise the entry. Returns inside P's region restore; the others just return.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block, Fn } from '@go-go-golems/compiler-toolkit';

type V = AnyValue;
type AnyBlock = Block<any>;

/** ops that use the frame: calls (they need an aligned stack), spill slots, stack arguments, result areas */
const FRAME_KINDS: ReadonlySet<string> = new Set([
  'call', 'calli', 'callr', 'rtcall', 'outarg', 'voutarg', 'tailarg', 'resaddr', 'resload', 'vresload', 'spill', 'reload', 'ldarg', 'vldarg',
]);
const CALLS: ReadonlySet<string> = new Set(['call', 'calli', 'callr', 'rtcall']);
/** at most this many blocks in an early exit */
const EXIT_MAX = 4;

const succs = (b: AnyBlock): AnyBlock[] => ((b.terminator as V | null)?.targets as AnyBlock[] | null) ?? [];

/** the blocks reachable from `from` without passing through `avoid` */
function reach(from: AnyBlock, avoid: AnyBlock | null = null): Set<AnyBlock> {
  const seen = new Set<AnyBlock>();
  const work = [from];
  while (work.length) {
    const b = work.pop()!;
    if (seen.has(b) || b === avoid) continue;
    seen.add(b);
    work.push(...succs(b));
  }
  return seen;
}

/** the entry's early exit and the other successor P, or null */
function shape(f: Fn<any>): { exit: Set<AnyBlock>; P: AnyBlock } | null {
  const E = f.entry as AnyBlock;
  const t = succs(E);
  if (E.preds.length || t.length !== 2 || t[0] === t[1]) return null;
  for (const [L, P] of [[t[0]!, t[1]!], [t[1]!, t[0]!]]) {
    if (P.preds.length !== 1) continue;
    const exit = reach(L);
    if (exit.size > EXIT_MAX || exit.has(P) || exit.has(E)) continue;
    let ok = true;
    for (const b of exit) {
      if (b.preds.some((q: AnyBlock) => q !== E && !exit.has(q))) ok = false;
      const k = (b.terminator as V | null)?.kind;
      if (succs(b).length === 0 && k !== 'ret' && k !== 'trapc') ok = false;
      if ((b.values() as V[]).some(v => FRAME_KINDS.has(v.kind))) ok = false;
    }
    if (ok) return { exit, P };
  }
  return null;
}

/**
 * Before allocation: give the values of the entry block that P's region reads a copy of their own at P's start (see the
 * header). Only when P's region makes a call (which is what needs callee-saved registers) and the entry makes none.
 * Returns the number of copies made.
 */
export function splitEntry(f: Fn<any>): number {
  const s = shape(f);
  if (!s) return 0;
  const E = f.entry as AnyBlock;
  if ((E.values() as V[]).some(v => FRAME_KINDS.has(v.kind))) return 0;
  const region = reach(s.P);
  if (![...region].some(b => (b.values() as V[]).some(v => CALLS.has(v.kind)))) return 0;
  const first = (s.P.values() as V[]).find(v => v.kind !== 'arg')!;
  let n = 0;
  for (const v of E.values() as V[]) {
    if (v.op.terminator || !v.hasResult) continue;
    const far = (v.uses as V[]).filter(u => u.block !== E && !s.exit.has(u.block as AnyBlock));
    if (!far.length) continue;
    const c = (f.builder(first) as unknown as AnyBuilder).split(v);
    for (const u of new Set(far)) u._swapArg(v, c);
    n++;
  }
  return n;
}

/**
 * After allocation: the block whose start gets the prologue, and the blocks that run with the frame made (see the
 * header); null when that is the entry and so every block. `saved` are the callee-saved registers the function saves.
 */
export function prologueBlock(f: Fn<any>, saved: ReadonlySet<string>, frame: boolean): { P: AnyBlock; region: Set<AnyBlock> } | null {
  const E = f.entry as AnyBlock;
  if (!saved.size && !frame) return null;
  const s = shape(f);
  if (!s) return null;
  const region = reach(s.P);
  // the rest of the function never enters P's region (P dominates it)
  for (const b of reach(E, s.P)) if (region.has(b)) return null;
  for (const b of f.blocks as AnyBlock[]) {
    if (region.has(b)) continue;
    for (const v of b.values() as V[]) {
      if (FRAME_KINDS.has(v.kind)) return null;
      const r = tk.regs.get(v);
      if (r !== undefined && saved.has(r)) return null;
    }
  }
  return { P: s.P, region };
}
