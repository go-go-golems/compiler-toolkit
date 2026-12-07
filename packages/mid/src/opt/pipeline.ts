// opt/pipeline.ts — the optimizer every front end's mid can go through before the targets' own pipelines (design
// §7): the target-independent passes of opt/, in order. ctk-c runs it on every program it lowers (apps/c's
// compileProgram), so x86-64, AArch64, RV32 and the Wasm output all start from optimized mid.
//
//   simplify   folding, identities, rotates, address offsets, small copies, branches on constants and diamonds as
//              selects, CFG cleanup, dce (simplify.ts)
//   inline     small non-recursive callees, callees first, each caller simplified after (inline.ts), and its tail
//              recursion made a loop (tre.ts)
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

/** the passes optimizeMid runs, by the names OptOptions.skip takes */
export const OPT_PASSES = ['inline', 'tre', 'simplify', 'gvn', 'licm', 'idiom', 'promote', 'unswitch', 'sr'] as const;

/**
 * Optimize a module of mid in place. For finding the pass and the function that miscompile a program, `opts.skip`
 * leaves passes out and `opts.functions` [lo, hi) runs gvn, licm, sr and the last simplify only on the module's functions
 * lo..hi-1 (with sr). ctk-c takes both as CompileOptions, which its node entry points fill from CTK_OPT_SKIP and
 * CTK_OPT_FUNCS; CTK-015's script 19 bisects with them.
 */
export function optimizeMid(ir: ModuleOf<MidIR>, opts0: OptOptions = {}): void {
  const skip = new Set(opts0.skip ?? []);
  const opts: OptOptions = { ...opts0 };
  const [lo, hi] = opts.functions ?? [0, Infinity];
  const seen = opts.observe ?? (() => {});
  const simplify = (f: AnyFn) => {
    if (skip.has('simplify')) return;
    simplifyFunction(f, opts);
    seen('simplify', f);
  };
  const after = (f: AnyFn) => {
    simplify(f);
    if (!skip.has('tre') && treFunction(f)) {
      seen('tre', f);
      simplify(f);
    }
  };
  if (skip.has('inline')) for (const f of ir.fns as AnyFn[]) after(f);
  else
    inlineCalls(ir, {
      selfLevels: 0,
      maxCallee: OPT_MAX_CALLEE,
      after: f => {
        seen('inline', f as AnyFn);
        after(f as AnyFn);
      },
    });
  // a whole program: which static objects' addresses escape, after inlining (alias.ts)
  const wp = opts.wholeProgram;
  if (wp) opts.globals = new GlobalEscapes(ir.fns as AnyFn[], wp.addressedInData, ir.meta as unknown as ModuleTypes, wp.tableFunctions);
  (ir.fns as AnyFn[]).forEach((f, i) => {
    if (i < lo || i >= hi) return;
    // each pass with its name for observe (a pass that changes nothing is reported too: whether it did is the
    // observer's to see)
    const gvn = () => {
      if (skip.has('gvn')) return;
      gvnFunction(f, opts);
      seen('gvn', f);
    };
    const pass = (name: string, run: () => number | boolean): boolean => {
      if (skip.has(name)) return false;
      const changed = !!run();
      seen(name, f);
      return changed;
    };
    gvn();
    if (pass('licm', () => licmFunction(f, opts))) gvn();
    if (pass('idiom', () => idiomFunction(f, opts))) simplify(f);
    if (pass('promote', () => promoteFunction(f, opts))) {
      simplify(f);
      gvn();
    }
    if (pass('unswitch', () => unswitchFunction(f))) {
      simplify(f);
      gvn();
    }
    if (pass('sr', () => srFunction(f, opts))) gvn();
    simplify(f);
  });
}
