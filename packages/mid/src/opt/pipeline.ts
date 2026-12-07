// opt/pipeline.ts — the optimizer every front end's mid can go through before the targets' own pipelines (design
// §7): the target-independent passes of opt/, in order. ctk-c runs it on every program it lowers (apps/c's
// compileProgram), so x86-64, AArch64, RV32 and the Wasm output all start from optimized mid.
//
//   simplify   folding, identities, rotates, address offsets, branches on constants, CFG cleanup, dce (simplify.ts)
//   inline     small non-recursive callees, callees first, each caller simplified after (inline.ts), and its tail
//              recursion made a loop (tre.ts)
//   gvn        common subexpressions, loads and global reads (gvn.ts)
//   licm       loop-invariant values and loads to preheaders (licm.ts), then simplify again

import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { MidIR } from '../ir.ts';
import { simplifyFunction } from './simplify.ts';
import { inlineCalls } from './inline.ts';
import { gvnFunction } from './gvn.ts';
import { treFunction } from './tre.ts';
import { licmFunction } from './licm.ts';
import type { AnyFn, OptOptions } from './util.ts';

export type { OptOptions } from './util.ts';

/** the largest callee the optimizer inlines (values, after simplification) */
export const OPT_MAX_CALLEE = 40;

/** optimize a module of mid in place */
export function optimizeMid(ir: ModuleOf<MidIR>, opts: OptOptions = {}): void {
  const after = (f: AnyFn) => {
    simplifyFunction(f, opts);
    if (treFunction(f)) simplifyFunction(f, opts);
  };
  inlineCalls(ir, { selfLevels: 0, maxCallee: OPT_MAX_CALLEE, after: f => after(f as AnyFn) });
  for (const f of ir.fns as AnyFn[]) {
    gvnFunction(f);
    if (licmFunction(f, opts)) gvnFunction(f);
    simplifyFunction(f, opts);
  }
}
