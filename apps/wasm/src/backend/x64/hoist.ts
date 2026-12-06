// x64/hoist.ts — v128 constants out of loops, a pass on the wasm IR before x86-64's IR passes (CTK-013).
//
// The selector builds each value where the wasm IR defines it, and the wasm IR defines values where the Wasm code
// does. clang's Wasm may define a v128 constant inside a loop and reuse its local after the loop: jacobi2d's `0.2,0.2`
// is defined in the first sweep's inner loop and read again by the second sweep. On x86-64 a v128 constant is a load
// from the constant pool (or pxor/pcmpeqd), so the first sweep reloaded it every iteration, and the constant, a v128
// used outside its loop, kept `canClone` (opt/clone.ts) from copying the loop for the checked build's versioning.
//
// A v128.const defined in a loop and used after it moves to the end of that loop's preheader (the innermost loop's,
// when it has one that ends in a jump). The preheader dominates the loop, so it dominates every use. Not the constants
// of all zeros or all ones (one register instruction each), and not scalar constants: an integer constant is an
// immediate, a float constant a memory operand of its instruction.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Block } from '@go-go-golems/compiler-toolkit';

type V = AnyValue;

export const hoistConstants = tk
  .pass('hoist-v128-constants')
  .about('v128 constants defined in a loop move to its preheader')
  .run(fn => {
    const loops = tk.std.loops(fn);
    for (const v of [...(fn.values() as V[])]) {
      if (v.kind !== 'v128.const') continue;
      // all zeros or all ones: one register instruction (pxor, pcmpeqd) that is cheaper than a register held across
      // the loop (sieve's zero vector, hoisted, was spilled and reloaded)
      const bytes = Array.from(v.attrs.value as ArrayLike<number>);
      if (bytes.every(x => x === 0) || bytes.every(x => x === 0xff)) continue;
      const L = loops.of(v.block as Block<any>);
      // only a constant that is also used after its loop (the pattern above): it is live across the loop's end
      // anyway. Constants used only inside their loop stay there: hoisted, they hold a register through the loop, and
      // the allocator, which does not rematerialize, spilled them in nbody's and sha256's loops (more stack traffic
      // than the reload it saves)
      if (!L || !(v.uses as V[]).some(u => !L.contains(u))) continue;
      const P = L?.preheader as Block<any> | null | undefined;
      const t = P?.terminator as V | null | undefined;
      if (!t || t.kind !== 'jump') continue;
      const c = (fn.builder(t) as unknown as AnyBuilder)['v128.const']({ value: v.attrs.value });
      v.replaceUses(c);
      v.erase();
    }
  });
