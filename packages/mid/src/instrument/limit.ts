// instrument/limit.ts — a limit on how long a program runs: a counter in the program's own linear memory that every
// basic block decrements, and a trap when it is used up. A page that runs code a reader has just typed can call it on
// its own thread and still get control back from an endless loop. It is a pass over mid, like profile.ts, so it works
// alike on every target.
//
// The counter: one i64 in memory 0. A frontend that knows a place the program never uses gives its address. Otherwise
// it is in a page added at the end of the initial memory, as profile.ts adds its counters; a program whose allocator
// takes all of `memory.size` for itself would write over it there. It is zero at the start: the host stores the number
// of blocks a call may run before it makes the call, and reads the counter to tell a call that used up its steps (0)
// from one that trapped for another reason.
//
// The code in a block: load the counter, subtract 1, and store the difference at an address that is the counter's own
// while the difference is not negative, and the last bytes of the address space otherwise. That store traps. There is
// no branch, so the control flow graph, and what a backend makes of its loops, stay as they are.

import type { AnyBuilder, ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { MidIR } from '../ir.ts';
import type { WasmModule } from '../module.ts';
import type { AnyBlock, AnyFn, V } from '../opt/util.ts';

/** where a limited program keeps its counter: the address in memory 0 of one little-endian i64 */
export interface StepLimit {
  address: number;
}

const PAGE = 65536;

/**
 * Make every basic block of `ir` use up one step (see the header). `place` is an address of eight bytes, aligned to 8,
 * inside the initial memory, that nothing else uses. Without it, `module`'s memory 0 gets a page more. Changes `ir` in
 * place. The program must define memory 0 itself. Apply it last, after the optimizer.
 */
export function limitMid(ir: ModuleOf<MidIR>, module: WasmModule, place?: number): StepLimit {
  if (module.imports.some(i => i.desc.kind === 'memory') || !module.mems.length)
    throw new Error('limitMid: the program must define its memory 0');
  const { limits } = module.mems[0]!;
  if (place !== undefined && (place < 0 || place % 8 || place + 8 > limits.min * PAGE))
    throw new Error(`limitMid: no counter fits at ${place}`);
  const address = place ?? limits.min * PAGE;
  if (place === undefined) {
    limits.min += 1;
    if (limits.max !== undefined && limits.max < limits.min) limits.max = limits.min;
  }
  for (const fn of ir.fns as AnyFn[])
    for (const blk of fn.blocks as AnyBlock[]) {
      const first = (blk.values() as V[]).find(v => v.kind !== 'arg') ?? (blk.terminator as V);
      const b = fn.builder(first) as unknown as AnyBuilder;
      b.loc(null);
      const at = b['i32.const'](address);
      const left = b['i64.sub'](b['i64.load'](at, { offset: 0, align: 3 }), b['i64.const'](1n));
      const sign = b['i32.wrap_i64'](b['i64.shr_s'](left, b['i64.const'](63n)));
      b['i64.store'](b['i32.or'](at, sign), left, { offset: 0, align: 3 });
    }
  return { address };
}
