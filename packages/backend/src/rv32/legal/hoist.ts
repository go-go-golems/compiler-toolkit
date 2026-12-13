// hoist.ts — constants out of loops, on the legalized IR (wasm-rv32), before selection.
//
// An i32 constant outside [-2048, 2047] costs one or two instructions (lui, addi) where it is materialized, and an f32
// constant other than +0 two (li, fmv.w.x): inside a loop, every iteration pays them. RISC-V has no larger immediates,
// so this is RV32's concern (x86-64 encodes 32-bit immediates). The pass moves such a constant of a loop to the loop's
// preheader (made when missing: opt/clone.ts), shared by every use of the same constant in the loop, so it is
// materialized once per entry and lives in a register (or a spill slot) across the loop. Constants that fit an
// immediate stay where they are: selection folds them into the instruction that uses them.
//
// Only loops without calls (call, call_indirect, a helper, a runtime call): across a call a hoisted constant needs a
// callee-saved register or a slot, which costs about what it saves. A constant moves to the preheader of the outermost
// such loop that contains it. Moving a constant is always exact: it has no operands and no effect.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block, Fn, Loop } from '@go-go-golems/compiler-toolkit';
import { ensurePreheader } from '@go-go-golems/ctk-mid';

type V = AnyValue;
type AnyBlock = Block<any>;

const fits12 = (k: number): boolean => k >= -2048 && k <= 2047;
/** ops that are calls on RV32 (selection makes a call of them) */
const CALLS: ReadonlySet<string> = new Set([
  'call', 'call_indirect', 'helper', 'memory.grow', 'memory.fill', 'memory.copy', 'memory.init', 'data.drop',
  'table.get', 'table.set', 'table.size', 'table.grow', 'table.fill', 'table.copy', 'table.init', 'elem.drop',
]);

/** whether a constant costs instructions where it is (it does not fit an immediate) */
function costly(v: V): boolean {
  if (v.kind === 'i32.const') return !fits12(v.attrs.value | 0);
  if (v.kind === 'f32.const') return (v.attrs.bits | 0) !== 0;
  return false;
}
const keyOf = (v: V): string => `${v.kind}:${v.kind === 'f32.const' ? v.attrs.bits | 0 : v.attrs.value | 0}`;

export const hoistConstants = tk
  .pass('rv32-hoist-constants')
  .doc({ summary: 'i32 constants that need lui and f32 constants out of loops without calls, to the preheader' })
  .run(fn => {
    const loops = tk.std.loops(fn as Fn<any>).all as Loop<AnyBlock>[];
    if (!loops.length) return;
    const callFree = new Set(loops.filter(L => !L.body.some(b => (b.values() as V[]).some(v => CALLS.has(v.kind)))));
    // the outermost call-free loop of each block
    const target = new Map<AnyBlock, Loop<AnyBlock>>();
    for (const L of callFree) {
      for (const b of L.body) {
        const t = target.get(b);
        if (!t || L.body.length > t.body.length) target.set(b, L);
      }
    }
    const work = new Map<Loop<AnyBlock>, V[]>();
    for (const [b, L] of target)
      for (const v of b.values() as V[]) if (costly(v)) (work.get(L) ?? work.set(L, []).get(L)!).push(v);
    for (const [L, vs] of work) {
      const P = ensurePreheader(fn as Fn<any>, L);
      const b = (fn as Fn<any>).builder(P.terminator as V) as unknown as AnyBuilder;
      const made = new Map<string, V>();
      for (const v of vs) {
        const k = keyOf(v);
        let h = made.get(k);
        if (!h) {
          h = (v.kind === 'f32.const' ? b['f32.const']({ bits: v.attrs.bits }) : b['i32.const'](v.attrs.value | 0)) as V;
          made.set(k, h);
        }
        v.replaceUses(h);
        v.erase();
      }
    }
  });
