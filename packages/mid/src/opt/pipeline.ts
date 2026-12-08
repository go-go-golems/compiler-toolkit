// opt/pipeline.ts — the optimizer every front end's mid can go through before the targets' own pipelines (design
// §7): the target-independent passes of opt/, in order. ctk-c runs it on every program it lowers (apps/c's
// compileProgram), so x86-64, AArch64, RV32 and the Wasm output all start from optimized mid.
//
//   simplify   folding, identities, rotates, address offsets, small copies, branches on constants and diamonds as
//              selects, CFG cleanup, dce (simplify.ts)
//   inline     small non-recursive callees and always_inline ones, callees first, each caller simplified after
//              (inline.ts), and its tail recursion made a loop (tre.ts)
//   gvn        common subexpressions, loads past writes that cannot touch them, stores forwarded, global reads (gvn.ts)
//   licm       loop-invariant values and loads to preheaders (licm.ts)
//   idiom      a loop that stores one value at consecutive addresses becomes memory.fill (idiom.ts; memoryUB only)
//   promote    a word of a static object a loop loads and stores, which nothing else in the loop reaches, kept in a
//              value through the loop (promote.ts; whole programs only), then simplify and gvn again
//   unswitch   a loop that branches on an invariant condition as two loops, one per outcome (unswitch.ts), then
//              simplify and gvn again
//   sr         addresses of induction variables walked as pointers (sr.ts), then simplify again
//
// After it, a front end that knows its module's roots (exports, table) removes the functions nothing reaches any more
// (dead.ts, removeDeadFunctions: ctk-c's static functions every call of which was inlined).
//
// Each pass is a toolkit pass (tk.pass) under its name, so provenance credits each change to the pass that made it, and
// the toolkit's instruments see every pass on every function: tk.instruments.skip(OPT_PASSES' names) and only([lo, hi])
// bisect a miscompile (ctk-c's CTK_OPT_SKIP and CTK_OPT_FUNCS), trace and time watch the optimizer (the workbench).

import { tk } from '@go-go-golems/compiler-toolkit';
import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { MidIR } from '../ir.ts';
import { simplifyFunction } from './simplify.ts';
import { inlineCalls } from './inline.ts';
import { gvnFunction } from './gvn.ts';
import { treFunction } from './tre.ts';
import { licmFunction } from './licm.ts';
import { srFunction } from './sr.ts';
import { unswitchFunction } from './unswitch.ts';
import { promoteFunction } from './promote.ts';
import { idiomFunction } from './idiom.ts';
import { GlobalEscapes } from './alias.ts';
import type { ModuleTypes } from './alias.ts';
import type { AnyFn, OptOptions } from './util.ts';

export type { OptOptions } from './util.ts';

/** the largest callee the optimizer inlines (values, after simplification) */
export const OPT_MAX_CALLEE = 40;

/** the passes optimizeMid runs, by name (what tk.instruments.skip takes, and what provenance and traces show) */
export const OPT_PASSES = ['inline', 'tre', 'simplify', 'gvn', 'licm', 'idiom', 'promote', 'unswitch', 'sr'] as const;

/**
 * Optimize a module of mid in place: inline (each caller cleaned up after it: simplify, tre), then, on each function in
 * turn, the per-function passes. Each is a toolkit pass under its name (OPT_PASSES). To find the pass and the function
 * that miscompile a program, run it under tk.instruments.skip([...names]) and tk.instruments.only([lo, hi]) (ctk-c's
 * CTK_OPT_SKIP and CTK_OPT_FUNCS; CTK-015's script 19 bisects with them). With inline skipped, each function is still
 * cleaned up first.
 */
export function optimizeMid(ir: ModuleOf<MidIR>, opts0: OptOptions = {}): void {
  // the passes read opts when they run: opts.globals is set after inlining
  const opts: OptOptions = { ...opts0 };
  const fnPass = (name: string, f: (fn: AnyFn) => number | boolean) => tk.pass(name).run(fn => f(fn as unknown as AnyFn));
  const simplify = fnPass('simplify', f => simplifyFunction(f, opts));
  const tre = fnPass('tre', f => treFunction(f));
  const gvn = fnPass('gvn', f => gvnFunction(f, opts));
  const licm = fnPass('licm', f => licmFunction(f, opts));
  const idiom = fnPass('idiom', f => idiomFunction(f, opts));
  const promote = fnPass('promote', f => promoteFunction(f, opts));
  const unswitch = fnPass('unswitch', f => unswitchFunction(f));
  const sr = fnPass('sr', f => srFunction(f, opts));
  const cleanup = tk.seq(simplify, tk.ifChanged(tre, simplify));
  let inlined = false;
  const inline = tk.pass('inline').module(m => {
    inlined = true;
    inlineCalls(m, { selfLevels: 0, maxCallee: OPT_MAX_CALLEE, after: f => void cleanup.applyTo(f), log: opts.log });
  });
  const perFunction = tk.seq(
    gvn,
    tk.ifChanged(licm, gvn),
    tk.ifChanged(idiom, simplify),
    tk.ifChanged(promote, tk.seq(simplify, gvn)),
    tk.ifChanged(unswitch, tk.seq(simplify, gvn)),
    tk.ifChanged(sr, gvn),
    simplify,
  );
  ir.apply(inline);
  if (!inlined) for (const f of ir.fns) cleanup.applyTo(f);
  // a whole program: which static objects' addresses escape, after inlining (alias.ts)
  const wp = opts.wholeProgram;
  if (wp) opts.globals = new GlobalEscapes(ir.fns as AnyFn[], wp.addressedInData, ir.meta as unknown as ModuleTypes, wp.tableFunctions);
  for (const f of ir.fns) perFunction.applyTo(f);
}
