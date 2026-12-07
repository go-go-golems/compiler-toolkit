// rv32/rom-f64.ts — the cycle model's f64 helpers at the board's measured cost (CTK-007 R4).
//
// On the emulator the f64 helpers are the toolchain's libgcc and newlib (helpers-lib.ts), run instruction by
// instruction; on the board they are the P4 ROM's libgcc and the firmware's libm, whose costs differ a lot (the ROM's
// __muldf3 is about a third of the toolchain's, its __divdf3 a bit slower). For the model to predict the board, these
// hooks replace a helper with the same function computed on the host (JavaScript numbers are IEEE binary64 with round
// to nearest even, as the soft-float routines) and charge the cycles measured on the board for one call
// (ttmp CTK-007 scripts/83-f64-microbench.ts, `calibrate`). Only for measuring: the emulator runtime's spec runs keep
// the real helpers.

import type { CycleModel, Machine } from '@go-go-golems/rv32';
import { HELPERS_LIB } from './helpers-lib.ts';

const dv = new DataView(new ArrayBuffer(8));
const arg = (m: Machine, i: number): number => {
  dv.setInt32(0, m.x[10 + i]!, true);
  dv.setInt32(4, m.x[11 + i]!, true);
  return dv.getFloat64(0, true);
};
const ret = (m: Machine, x: number): void => {
  dv.setFloat64(0, x, true);
  m.ret(dv.getInt32(0, true), dv.getInt32(4, true));
};
/** libgcc's comparison results: lt/le give 1 for unordered, gt/ge give -1 */
const cmp = (a: number, b: number, unordered: number): number => (a !== a || b !== b ? unordered : a < b ? -1 : a > b ? 1 : 0);

/** the helpers the hooks implement (ilp32f: a double in two integer registers, low word first) */
export const ROM_F64_HOOKS: Record<string, (m: Machine) => void> = {
  __adddf3: m => ret(m, arg(m, 0) + arg(m, 2)),
  __subdf3: m => ret(m, arg(m, 0) - arg(m, 2)),
  __muldf3: m => ret(m, arg(m, 0) * arg(m, 2)),
  __divdf3: m => ret(m, arg(m, 0) / arg(m, 2)),
  sqrt: m => ret(m, Math.sqrt(arg(m, 0))),
  __floatsidf: m => ret(m, m.x[10]! | 0),
  __floatunsidf: m => ret(m, m.x[10]! >>> 0),
  __eqdf2: m => m.ret(arg(m, 0) === arg(m, 2) ? 0 : 1),
  __nedf2: m => m.ret(arg(m, 0) === arg(m, 2) ? 0 : 1),
  __ltdf2: m => m.ret(cmp(arg(m, 0), arg(m, 2), 1)),
  __ledf2: m => m.ret(cmp(arg(m, 0), arg(m, 2), 1)),
  __gtdf2: m => m.ret(cmp(arg(m, 0), arg(m, 2), -1)),
  __gedf2: m => m.ret(cmp(arg(m, 0), arg(m, 2), -1)),
  __unorddf2: m => m.ret(arg(m, 0) !== arg(m, 0) || arg(m, 2) !== arg(m, 2) ? 1 : 0),
};

/** Replace the named helpers in the model's machine with hooks that cost `cycles[name]` cycles a call. */
export function stubF64Helpers(cm: CycleModel, cycles: Record<string, number>): void {
  for (const [name, c] of Object.entries(cycles)) {
    const fn = ROM_F64_HOOKS[name];
    const at = HELPERS_LIB.symbols[name];
    if (!fn || at === undefined) throw new Error(`rom-f64: no hook for ${name}`);
    cm.stub(at, fn, c);
  }
}
