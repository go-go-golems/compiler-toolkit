// x64/target.ts — the x86-64 machine IR described for the target-independent allocator (common/target.ts).

import type { AnyBuilder, AnyValue } from '@go-go-golems/compiler-toolkit';
import type { InstrInfo, Target } from '../common/target.ts';
import { clsOf, opDesc } from './ir.ts';

/** general registers in the order the allocator prefers them: caller-saved first, callee-saved (saved once) after */
export const GPRS: readonly string[] = ['rax', 'rcx', 'rdx', 'rsi', 'rdi', 'r8', 'r9', 'r10', 'rbx', 'rbp', 'r12', 'r13', 'r14'];
/** XMM registers; xmm15 is the emitter's scratch */
export const XMMS: readonly string[] = Array.from({ length: 15 }, (_, i) => `xmm${i}`);

/** values the allocator recomputes instead of spilling (common/regalloc.ts): constants and fixed addresses */
const REMAT: ReadonlySet<string> = new Set(['imm', 'fimm', 'ctxaddr']);

export const x64Target: Target = {
  name: 'x86-64',
  classes: [
    { name: 'g', regs: GPRS, scratch: 'r11' },
    { name: 'x', regs: XMMS, scratch: 'xmm15' },
  ],
  classOf: clsOf,
  classOfReg: r => (r.startsWith('xmm') ? 'x' : 'g'),
  info(v: AnyValue): InstrInfo {
    const d = opDesc(v);
    if (!d) return {};
    const a = v.attrs;
    return {
      tied: typeof d.tied === 'function' ? d.tied(a) : d.tied,
      clobbers: typeof d.clobbers === 'function' ? d.clobbers(a) : d.clobbers,
      early: typeof d.early === 'function' ? d.early(a) : d.early,
      copy: d.copy,
      commutative: d.commutative?.(a),
    };
  },
  regArgs: v => (v.op.terminator ? (v.own as AnyValue[]) : v.args),
  copy: (b: AnyBuilder, x: AnyValue) => b.copy(x),
  spill: (b: AnyBuilder, x: AnyValue, slot: number) => b.spill(x, { slot }),
  reload: (b: AnyBuilder, slot: number, cls: string) => b.reload({ slot, cls }),
  remat: v => REMAT.has(v.kind),
  rematerialize: (b: AnyBuilder, v: AnyValue) => (b as any)[v.kind]({ ...v.attrs }),
};
