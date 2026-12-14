// compile.ts — a module of mid with its module description to x86-64 (or, with `target: 'a64'`, AArch64) assembler text
// (`compileMid`; apps/wasm's `compileWasm` decodes, validates and translates a Wasm binary to mid first): mid's
// legalization to the Wasm subset, bounds checks for the checked build and their optimization (opt/), branches on
// combined conditions split into chains (common/branches.ts), select, allocate, emit. With `verify`, tk.std.verifySSA checks mid after translation and after each IR pass, and the
// machine IR after selection. The result is a string; assembling and linking it with the runtime is apps/wasm's
// native/build.ts's job (the compiler core uses no node APIs, so it can run elsewhere).

import { WASM2, boundsChecks, checkOpt, duplicateReturns, legalizeMidWith, unrollLoops, vectorizeLoops, vectorizeLoopsTo } from '@go-go-golems/ctk-mid';
import type { Features, MidIR, ModuleMeta, VectorizeDecision, WasmModule } from '@go-go-golems/ctk-mid';
import type { AnyValue, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { layout } from './abi.ts';
import { NativeEntries } from './common/entries.ts';
import { stopwatch } from './common/stopwatch.ts';
import { splitBranches } from './common/branches.ts';
import { tk } from '@go-go-golems/compiler-toolkit';
import { INT_ARGS as x64IntArgs, FLOAT_ARGS as x64FloatArgs } from './x64/ir.ts';
import { INT_ARGS as a64IntArgs, FLOAT_ARGS as a64FloatArgs } from './a64/abi.ts';
import { makeSelect } from './x64/select.ts';
import { hoistConstants } from './x64/hoist.ts';
import { emitModule, funcSymbol, startModule } from './x64/module.ts';
import type { FunctionStats } from './x64/module.ts';
import { makeSelect as makeSelectA64 } from './a64/select.ts';
import { emitModule as emitModuleA64 } from './a64/module.ts';

/** small return blocks once per incoming edge (mid's duplicateReturns), as a module pass */
const retdup = tk.pass('retdup').module(m => duplicateReturns(m));

/** the native targets: x86-64 (System V) and AArch64 (AAPCS64), both Linux */
export type NativeTarget = 'x64' | 'a64';

export interface CompileOptions {
  /** For full-module output, observe instructions with a machine IR operation.
   * Zero-based assembly line, after final layout. Read the value synchronously. */
  onInstruction?: (line: number, value: AnyValue) => void;
  features?: Features;
  /** explicit bounds checks (mem.check before every access) instead of relying on the guard region alone */
  checked?: boolean;
  /** SysV symbols for exports with C names (as the benchmark driver calls bench_run) */
  cExports?: boolean;
  /** a symbol `int name(void)` that instantiates the module (the benchmark driver's bench_init) */
  initSymbol?: string;
  name?: string;
  /** the IR optimizations (opt/): default on; false compiles phase 2's way, for comparisons */
  opt?: boolean;
  /** the loop vectorizer (opt/vectorize.ts), one of the IR optimizations: default on; false for comparisons */
  vectorize?: boolean;
  /**
   * a debug log of the vectorizer: one decision per loop it looked at (vectorized, refused or skipped, and why), in
   * the order of the module's functions (CTK-015 phase 4c's census, its script 24)
   */
  vectorizeLog?: VectorizeDecision[];
  /** tk.std.verifySSA after translation, after every IR pass and after selection (the tests turn it on) */
  verify?: boolean;
  /** the target (default x64) */
  target?: NativeTarget;
  /** x64 profiling: receive the allocated direct call at each emitted local ELF label. */
  x64CallSites?: Map<string, AnyValue>;
  /**
   * x86-64: a branch on one of mid's overflow predicates (i32.add_overflow, …) as add, sub (cmp) or imul and jo
   * (default on); false expands the predicates into sign tests, as for the other targets (for comparisons)
   */
  overflowBranches?: boolean;
  /**
   * branches on an and, or or select of compares split into chains of branches on the compares (common/branches.ts;
   * default: opt); false keeps the combined conditions, for comparisons
   */
  splitBranches?: boolean;
}

export interface Compiled {
  asm: string;
  module: WasmModule;
  stats: FunctionStats[];
  /** milliseconds per stage: legalize, hoist, vectorize, unroll, retdup, checks, branches, select, allocate, emit (those that ran) */
  times: Record<string, number>;
}

/**
 * a module of mid (`m` describes everything around its code: types, imports, globals, memory, data, exports). Each step
 * is a toolkit pass, lowering or stage (retdup, the emitter), so the toolkit's instruments (tk.instrument) see them all.
 */
export function compileMid(m: WasmModule, ir: ModuleOf<MidIR>, opts: CompileOptions = {}, times: Record<string, number> = {}): Compiled {
  const features = opts.features ?? WASM2;
  const timer = stopwatch(times);
  const lap = (stage: string) => timer(stage);
  const verify = () => void (opts.verify && ir.apply(tk.std.verifySSA));
  verify();
  // x86-64 selects a branch on an overflow predicate (bro); AArch64 expands them for now. Both select the high
  // multiplies (x86-64: mul and imul; AArch64: umulh and smulh)
  const keepOverflow = opts.target !== 'a64' && opts.overflowBranches !== false;
  ir.apply(legalizeMidWith({ overflow: keepOverflow ? 'branches' : 'expand', mulh: 'keep' }));
  verify();
  lap('legalize');
  if (opts.opt !== false) {
    ir.apply(hoistConstants);
    verify();
    lap('hoist');
    if (opts.vectorize !== false) {
      ir.apply(opts.vectorizeLog ? vectorizeLoopsTo(opts.vectorizeLog) : vectorizeLoops);
      verify();
      lap('vectorize');
    }
    ir.apply(unrollLoops);
    verify();
    lap('unroll');
    // small return blocks once per incoming edge, so that a path without calls can return without the frame (x86-64's
    // shrink-wrapping, x64/shrink.ts; RV32's prepare.ts runs the same pass)
    if (opts.target !== 'a64') {
      ir.apply(retdup);
      verify();
      lap('retdup');
    }
  }
  if (opts.checked) {
    ir.apply(boundsChecks);
    verify();
    if (opts.opt !== false) {
      ir.apply(checkOpt);
      verify();
    }
    lap('checks');
  }
  if (opts.splitBranches ?? opts.opt !== false) {
    ir.apply(splitBranches);
    verify();
    lap('branches');
  }
  const lay = layout(m);
  const a64 = opts.target === 'a64';
  const entries = new NativeEntries(ir.meta as ModuleMeta);
  entries.planJumps(m, ir, (a64 ? a64IntArgs : x64IntArgs).length, (a64 ? a64FloatArgs : x64FloatArgs).length);
  const sel = (a64 ? makeSelectA64 : makeSelect)({ entries, meta: ir.meta as ModuleMeta, layout: lay, sym: funcSymbol, fold: opts.opt !== false }, ir.ir);
  const mir = sel.run(ir);
  if (opts.verify) mir.apply(tk.std.verifySSA);
  lap('select');
  // the emitter laps `allocate` and `emit` into times itself
  const { asm, stats } = tk.stage('allocate+emit', () => (a64 ? emitModuleA64 : emitModule)(m, mir, lay, { entries, features, onInstruction: opts.onInstruction, x64CallSites: opts.x64CallSites, cExports: opts.cExports, importsThrow: (ir.meta as ModuleMeta).importsThrow, initSymbol: opts.initSymbol, name: opts.name, times }), mir);
  return { asm, module: m, stats, times };
}

/**
 * Baseline x64 compilation with one complete signature table and a sequence
 * of disjoint Mid modules sharing the same IR and metadata. Each write accepts
 * whole lines without a final newline. Data and initializers can arrive last.
 */
export function streamX64(m: WasmModule, declarations: ModuleOf<MidIR>, write: (lines: string) => void) {
  const meta = declarations.meta as ModuleMeta;
  const lay = layout(m);
  const entries = new NativeEntries(meta);
  const sel = makeSelect({ entries, meta, layout: lay, sym: funcSymbol, fold: false }, declarations.ir);
  const emitter = startModule(m, lay, { entries, features: WASM2, importsThrow: meta.importsThrow }, write);
  const remaining = new Set(m.funcs.map((_, j) => j + meta.imports));
  const legalize = legalizeMidWith({ overflow: 'branches', mulh: 'keep' });
  return {
    emit(ir: ModuleOf<MidIR>) {
      ir.apply(legalize);
      for (const f of sel.run(ir).fns) {
        const i = f.meta.index as number;
        if (!remaining.delete(i)) throw new Error(`unexpected function index ${i}`);
        emitter.emit(f);
      }
    },
    finish(final: WasmModule) {
      if (remaining.size) throw new Error(`missing ${remaining.size} machine functions`);
      if (layout(final).size !== lay.size) throw new Error('module layout changed during emission');
      write(emitter.finish(final).asm);
    },
  };
}
