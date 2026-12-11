// prepare.ts — the passes on mid that run before RV32 legalization, in order:
//
//   inline     small direct calls, and three levels of direct recursion (mid's opt/inline.ts)
//   retdup     small return blocks copied per incoming edge, so a path without calls needs no frame (mid's
//              opt/retdup.ts)
//   unroll     counted loops of one block unrolled (mid's opt/unroll.ts), as the x86-64 pipeline does
//   bounds     a mem.check before every load and store (mid's legalize.ts): RV32 has no guard region
//   checks     the bounds-check optimization (mid's opt/checks.ts): merging, dominated checks, loop versioning
//   branches   branches on an and, or or select of compares split into chains (../../common/branches.ts)
//
// and, after legalization (`afterLegalize`), on the legalized IR:
//
//   hoist      constants that need lui (or an f32 constant's li + fmv) out of loops without calls (hoist.ts)
//
// Each keeps the IR executable, so the legalized module runs on the interpreter (`npm run spec:rv32`, in strict mode:
// an access out of bounds that no check covered is an error) as well as on the emulator (`npm run spec:rv32-emu`).
// The backend (../compile.ts) and the legalization engine (apps/wasm's rv32/engine.ts) share this function, so the
// interpreter checks the very IR that selection starts from. No node APIs.

import { tk } from '@go-go-golems/compiler-toolkit';
import type { Module } from '@go-go-golems/compiler-toolkit';
import { boundsChecks, checkOpt, unrollLoops, inlineCalls, duplicateReturns } from '@go-go-golems/ctk-mid';
import { hoistConstants } from './hoist.ts';
import { splitBranches } from '../../common/branches.ts';

export interface PrepareOptions {
  /** the IR optimizations (default true); false: bounds checks only, as R2/R3 compiled */
  opt?: boolean;
  /** inlining of small calls and of one level of direct recursion (default: opt) */
  inline?: boolean;
  /** levels of direct recursion inlined into a self-recursive function (default 3 with opt) */
  selfLevels?: number;
  /** copies of small return blocks per incoming edge (default: opt) */
  retdup?: boolean;
  /** unrolling of counted loops (default: opt) */
  unroll?: boolean;
  /** the bounds-check optimization (default: opt) */
  checkOpt?: boolean;
  /** branches on combined conditions split into chains of branches (default: opt) */
  splitBranches?: boolean;
  /** constants out of loops, after legalization (default: opt) */
  hoist?: boolean;
  /** tk.std.verifySSA after each pass (default false) */
  verify?: boolean;
}

export interface Prepared {
  /** whether the bounds-check optimization ran (selection then accepts accesses whose check is elsewhere) */
  checkOpt: boolean;
}

/** Run the passes on a translated module in place. */
export function prepareRv32(ir: Module<any>, opts: PrepareOptions = {}): Prepared {
  const opt = opts.opt !== false;
  const unroll = opts.unroll ?? opt;
  const checks = opts.checkOpt ?? opt;
  const verify = () => void (opts.verify && ir.apply(tk.std.verifySSA));
  if (opts.inline ?? opt) {
    ir.apply(tk.pass('inline').module(m => void inlineCalls(m, { selfLevels: opts.selfLevels ?? 3 })));
    verify();
  }
  if (opts.retdup ?? opt) {
    ir.apply(tk.pass('retdup').module(m => duplicateReturns(m)));
    verify();
  }
  if (unroll) {
    ir.apply(unrollLoops);
    verify();
  }
  ir.apply(boundsChecks);
  verify();
  if (checks) {
    ir.apply(checkOpt);
    verify();
  }
  if (opts.splitBranches ?? opt) {
    ir.apply(splitBranches);
    verify();
  }
  return { checkOpt: checks };
}

/** The passes on the legalized module (in place), before selection. */
export function afterLegalize(legal: Module<any>, opts: PrepareOptions = {}): void {
  if (opts.hoist ?? opts.opt !== false) {
    legal.apply(hoistConstants);
    if (opts.verify) legal.apply(tk.std.verifySSA);
  }
}
