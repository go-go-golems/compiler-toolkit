// a64/target.ts — the AArch64 machine IR described for the target-independent allocator (common/target.ts), in its
// four variants: plain; memory 0's size pinned in x27 (not allocatable then); with v128 values (v30 kept as a second
// scratch, and calls clobber v8-v15 too, whose upper halves a callee does not preserve); and both.

import type { AnyBuilder, AnyValue } from '@go-go-golems/compiler-toolkit';
import type { InstrInfo, Target } from '../common/target.ts';
import { CALLER_SAVED_WIDE, GPRS, MEMSIZE_REG, SCRATCH, VREGS, VSCRATCH, VSCRATCH2 } from './abi.ts';
import { clsOf, opDesc } from './ir.ts';

/** values the allocator recomputes instead of spilling (common/regalloc.ts): constants and fixed addresses */
const REMAT: ReadonlySet<string> = new Set(['imm', 'fimm', 'kbase', 'ctxaddr']);

function info(v: AnyValue, wide: boolean): InstrInfo {
  const d = opDesc(v);
  if (!d) return {};
  const a = v.attrs;
  return {
    tied: typeof d.tied === 'function' ? d.tied(a) : d.tied,
    clobbers: d.call && wide ? CALLER_SAVED_WIDE : typeof d.clobbers === 'function' ? d.clobbers(a) : d.clobbers,
    early: typeof d.early === 'function' ? d.early(a) : d.early,
    copy: d.copy,
    commutative: d.commutative?.(a),
  };
}

function makeTarget(pinned: boolean, wide: boolean): Target {
  return {
    name: 'aarch64',
    classes: [
      { name: 'g', regs: pinned ? GPRS.filter(r => r !== MEMSIZE_REG) : GPRS, scratch: SCRATCH },
      { name: 'v', regs: wide ? VREGS.filter(r => r !== VSCRATCH2) : VREGS, scratch: VSCRATCH },
    ],
    classOf: clsOf,
    classOfReg: r => (r.startsWith('v') ? 'v' : 'g'),
    info: v => info(v, wide),
    regArgs: v => (v.op.terminator ? (v.own as AnyValue[]) : v.args),
    copy: (b: AnyBuilder, x: AnyValue) => b.copy(x),
    spill: (b: AnyBuilder, x: AnyValue, slot: number) => b.spill(x, { slot }),
    reload: (b: AnyBuilder, slot: number, cls: string) => b.reload({ slot, cls }),
    remat: v => REMAT.has(v.kind),
    rematerialize: (b: AnyBuilder, v: AnyValue) => (b as any)[v.kind]({ ...v.attrs }),
  };
}

const TARGETS = [makeTarget(false, false), makeTarget(true, false), makeTarget(false, true), makeTarget(true, true)];
/** the target for a function: `pinned` when it keeps memory 0's size in x27, `wide` when it has v128 values */
export const a64Target = (pinned = false, wide = false): Target => TARGETS[(pinned ? 1 : 0) + (wide ? 2 : 0)];
