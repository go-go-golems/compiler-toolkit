// rv32/target.ts — the RV32 machine IR described for the target-independent allocator (common/target.ts).

import type { AnyBuilder, AnyValue } from '@go-go-golems/compiler-toolkit';
import type { InstrInfo, Target } from '../common/target.ts';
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
};
