// rv32/statbase.ts — static-data bases: accesses at constant addresses through a register that holds s11 + their upper
// part, shared by the accesses it reaches and made before call-free loops (CTK-015 phase 4c). On the RV32 machine IR,
// after selection, before sinking and scheduling.
//
// A C program's globals are at constant Wasm addresses; above 2047 an access is `loadk`/`storek`, which the emitter
// makes `li t6, hi; add t6, t6, s11; lw x, lo(t6)`, sharing t6 with the next access of the same upper part until
// something else writes t6 (every access through a register does), a call or a label. LLVM keeps such upper parts in
// registers instead: it hoists 33 `lui` out of Doom's R_RenderSegLoop and rematerializes 14 under pressure (CTK-015
// phase 4b, trace-repl). This pass does the same with a value, `natk {k: hi}` = s11 + hi, and accesses through it
// (`loadn`, `storen`, `storezn` at lo, one instruction each):
//   - before a loop without calls (the outermost such loop around the accesses, which has or gets a preheader), one
//     base per upper part its accesses use, made in the preheader;
//   - elsewhere, the first access of an upper part makes the base where it is, and the accesses it reaches use it:
//     those later in the block, and those of the blocks it dominates where every path from it is free of calls.
// A base never lives across a call, call_indirect or memory.grow (`call`, `calli`, `callr`, `reloadmem`): a callee may
// grow memory and move it, which changes s11. So it never needs a callee-saved register, and a copy made where it is
// read computes the same value.
//
// Whether a base stays in a register is the allocator's choice: under pressure it is rematerialized (natk is,
// common/regalloc.ts), and each access through it folds back to loadk/storek/storekz (target.ts foldRemat), the code
// as it was without this pass. Exact: (s11 + hi) + lo and s11 + (hi + lo) are the same address modulo 2^32.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block, Fn, Loop } from '@go-go-golems/compiler-toolkit';
import { preheader } from './natbase.ts';

type V = AnyValue;
type AnyBlock = Block<any>;

/** what changes s11 (a callee may grow memory) */
const MOVERS: ReadonlySet<string> = new Set(['call', 'calli', 'callr', 'reloadmem']);
/** accesses at a constant address and their forms through a native address */
const THROUGH: Record<string, string> = { loadk: 'loadn', storek: 'storen', storekz: 'storezn' };

const fits12 = (k: number): boolean => k >= -2048 && k <= 2047;
const lo12 = (off: number): number => (off << 20) >> 20;
const hiOf = (off: number): number => (off - lo12(off)) | 0;
/** an access this pass rewrites: at a constant address that needs an upper part */
const far = (v: V): boolean => v.kind in THROUGH && !fits12(v.attrs.off);
const callFree = (L: Loop<AnyBlock>): boolean => !(L.body as AnyBlock[]).some(b => (b.values() as V[]).some(v => MOVERS.has(v.kind)));

/** access u at a constant address, through base n (s11 + hi): the same access at lo */
function through(fn: Fn<any>, u: V, n: V): void {
  const b = fn.builder(u) as unknown as AnyBuilder;
  const attrs = { ty: u.attrs.ty, off: lo12(u.attrs.off) };
  const r = (u.kind === 'storek' ? b.storen(n, u.args[0], attrs) : (b as any)[THROUGH[u.kind]](n, attrs)) as V;
  const reg = tk.regs.get(u);
  if (reg !== undefined) tk.regs.set(r, reg);
  if (u.uses.length) u.replaceUses(r);
  u.erase();
}

/** Route fn's accesses at constant addresses through static-data bases; returns the number of accesses rewritten. */
export function staticBases(fn: Fn<any>): number {
  if (!(fn.values() as V[]).some(far)) return 0;
  const lp = tk.std.loops(fn);
  // bases before call-free loops: the outermost such loop of each access
  const outer = new Map<AnyBlock, Loop<AnyBlock>>();
  const free = (lp.all as Loop<AnyBlock>[]).filter(callFree);
  for (const L of free) for (const b of L.body as AnyBlock[]) if (!outer.has(b) || outer.get(b)!.body.length < L.body.length) outer.set(b, L);
  const wanted = new Map<Loop<AnyBlock>, Set<number>>();
  for (const [b, L] of outer)
    for (const v of b.values() as V[]) if (far(v)) (wanted.get(L) ?? wanted.set(L, new Set()).get(L)!).add(hiOf(v.attrs.off));
  for (const [L, his] of wanted) {
    const pre = preheader(fn, L.header as AnyBlock, new Set(L.body as AnyBlock[]), L.preheader as AnyBlock | null);
    if (!pre) continue;
    const b = fn.builder(pre.terminator as V) as unknown as AnyBuilder;
    for (const hi of his) b.natk({ k: hi });
  }
  // the bases each block's end has (upper part → base), in reverse postorder; a back edge of a call-free loop keeps
  // what the header has on entry (no call in the loop), any other edge not yet seen (a back edge) has none
  const back = new Map<AnyBlock, Set<AnyBlock>>();
  for (const L of tk.std.loops(fn).all as Loop<AnyBlock>[]) if (callFree(L)) back.set(L.header as AnyBlock, new Set(L.latches as AnyBlock[]));
  const out = new Map<AnyBlock, Map<number, V>>();
  let n = 0;
  for (const blk of tk.std.depthFirst(fn).rpo as AnyBlock[]) {
    let have: Map<number, V> | null = null;
    for (const p of new Set(blk.preds as AnyBlock[])) {
      const o = out.get(p);
      if (!o) {
        if (back.get(blk)?.has(p)) continue;
        have = new Map();
        break;
      }
      if (!have) have = new Map(o);
      else for (const [hi, v] of have) if (o.get(hi) !== v) have.delete(hi);
    }
    have ??= new Map();
    for (const v of [...(blk.values() as V[])]) {
      if (MOVERS.has(v.kind)) have.clear();
      else if (v.kind === 'natk' && (v.attrs.k & 0xfff) === 0) {
        // a base made before a loop, or a native induction value's start, where an equal one is at hand already: that
        // one (no call since it was made, so s11 is the same)
        const h = have.get(v.attrs.k | 0);
        if (h && !tk.regs.has(v)) {
          v.replaceUses(h);
          v.erase();
        } else have.set(v.attrs.k | 0, v);
      }
      else if (far(v)) {
        const hi = hiOf(v.attrs.off);
        let base = have.get(hi);
        if (!base) have.set(hi, (base = (fn.builder(v) as unknown as AnyBuilder).natk({ k: hi }) as V));
        through(fn, v, base);
        n++;
      }
    }
    out.set(blk, have);
  }
  return n;
}

export const staticDataBases = tk
  .pass('rv32-static-bases')
  .doc({ summary: 'accesses at constant addresses through s11 + their upper part, shared where no call intervenes, made before call-free loops' })
  .run(fn => void staticBases(fn as Fn<any>));
