// rv32/target.ts — the RV32 machine IR described for the target-independent allocator (common/target.ts).

import type { AnyBuilder, AnyValue } from '@go-go-golems/compiler-toolkit';
import type { InstrInfo, Target } from '../common/target.ts';
import { tk } from '@go-go-golems/compiler-toolkit';
import { CALLEE_SAVED_F, CALLEE_SAVED_X, clsOf, clsOfReg, opDesc } from './ir.ts';

/**
 * General registers in the order the allocator prefers them: caller-saved first (free in a leaf), callee-saved after
 * (saved once in the prologue). Not allocated: zero, ra, sp, gp, tp, t5 and t6 (scratch), s9-s11 (pinned).
 */
export const XREGS: readonly string[] = ['a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 't0', 't1', 't2', 't3', 't4', ...CALLEE_SAVED_X];
/** float registers; ft11 is the emitter's scratch */
export const FREGS: readonly string[] = [
  ...Array.from({ length: 8 }, (_, i) => `fa${i}`),
  ...Array.from({ length: 11 }, (_, i) => `ft${i}`),
  ...CALLEE_SAVED_F,
];

/**
 * Values the allocator recomputes instead of spilling: constants (li, fli) and fixed addresses (s11 + k, s11 + s10,
 * s9 + off). s11 and s10 change only at memory.grow and calls, and a value made from them is only ever live where they
 * have not changed (natbase.ts, nativ.ts, statbase.ts), so a copy made where it is read has the same value.
 */
const REMAT: ReadonlySet<string> = new Set(['li', 'fli', 'natk', 'natlim', 'ctxaddr']);
/** accesses through a native address (their first operand) and their forms at a constant address s11 + off */
const FOLD: Record<string, string> = { loadn: 'loadk', storen: 'storek', storezn: 'storekz' };

/**
 * An access through n = natk(k) at off becomes the access at the constant address s11 + (k + off) (loadk, storek,
 * storekz), which the emitter makes with t6 = s11 + its upper part, shared by neighbouring accesses (emit.ts constRef).
 */
function foldRemat(u: AnyValue, v: AnyValue): boolean {
  const to = FOLD[u.kind];
  if (!to || v.kind !== 'natk' || u.args[0] !== v || (u.kind === 'storen' && u.args[1] === v)) return false;
  const b = u.block!.fn.builder(u) as unknown as AnyBuilder;
  const attrs = { ty: u.attrs.ty, off: (v.attrs.k + u.attrs.off) | 0 };
  const n = (u.kind === 'storen' ? b.storek(u.args[1], attrs) : (b as any)[to](attrs)) as AnyValue;
  const r = tk.regs.get(u);
  if (r !== undefined) tk.regs.set(n, r);
  if (u.uses.length) u.replaceUses(n);
  u.erase();
  return true;
}

export const rv32Target: Target = {
  name: 'rv32',
  classes: [
    { name: 'x', regs: XREGS, scratch: 't6' },
    { name: 'f', regs: FREGS, scratch: 'ft11' },
  ],
  classOf: clsOf,
  classOfReg: clsOfReg,
  info(v: AnyValue): InstrInfo {
    const d = opDesc(v);
    if (!d) return {};
    return { tied: d.tied, clobbers: d.clobbers, copy: d.copy };
  },
  regArgs: v => (v.op.terminator ? (v.own as AnyValue[]) : v.args),
  copy: (b: AnyBuilder, x: AnyValue) => b.copy(x),
  spill: (b: AnyBuilder, x: AnyValue, slot: number) => b.spill(x, { slot }),
  reload: (b: AnyBuilder, slot: number, cls: string) => b.reload({ slot, cls }),
  remat: v => REMAT.has(v.kind),
  rematerialize: (b: AnyBuilder, v: AnyValue) => (b as any)[v.kind]({ ...v.attrs }),
  foldRemat,
};
