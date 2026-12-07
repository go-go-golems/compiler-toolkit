// compile.ts — a Wasm binary to x86-64 (or, with `target: 'a64'`, AArch64) assembler text: decode, validate, translate to
// mid (`compileWasm`); then, for any module of mid with its module description (`compileMid`, which a front end calls
// directly): mid's legalization to the Wasm subset, bounds checks for the checked build and their optimization (opt/),
// select, allocate, emit. With `verify`, tk.std.verifySSA checks mid after translation and after each IR pass, and the
// machine IR after selection. The result is a string; assembling and linking it with the runtime is native/build.ts's
// job (the compiler core uses no node APIs, so it can run elsewhere).

import { decode } from '../binary.ts';
import { validate } from '../validate.ts';
import { translate } from '../translate.ts';
import { WASM2, boundsChecks, checkOpt, duplicateReturns, legalizeMid, unrollLoops, vectorizeLoops } from '@go-go-golems/ctk-mid';
import type { Features, MidIR, ModuleMeta, WasmModule } from '@go-go-golems/ctk-mid';
import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import { layout } from './abi.ts';
import { tk } from '@go-go-golems/compiler-toolkit';
import { makeSelect } from './x64/select.ts';
import { hoistConstants } from './x64/hoist.ts';
import { emitModule, funcSymbol } from './x64/module.ts';
import type { FunctionStats } from './x64/module.ts';
import { makeSelect as makeSelectA64 } from './a64/select.ts';
import { emitModule as emitModuleA64 } from './a64/module.ts';

/** the native targets: x86-64 (System V) and AArch64 (AAPCS64), both Linux */
export type NativeTarget = 'x64' | 'a64';

export interface CompileOptions {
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
  /** tk.std.verifySSA after translation, after every IR pass and after selection (the tests turn it on) */
  verify?: boolean;
  /** the target (default x64) */
  target?: NativeTarget;
}

export interface Compiled {
  asm: string;
  module: WasmModule;
  stats: FunctionStats[];
  /** milliseconds per stage */
  times: Record<string, number>;
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** milliseconds per stage, and a lap timer */
function stopwatch(times: Record<string, number>): (stage: string) => void {
  let t0 = now();
  return k => {
    const t = now();
    times[k] = (times[k] ?? 0) + t - t0;
    t0 = t;
  };
}

export function compileWasm(bytes: Uint8Array, opts: CompileOptions = {}): Compiled {
  const features = opts.features ?? WASM2;
  const times: Record<string, number> = {};
  const lap = stopwatch(times);
  const m = decode(bytes, { features });
  validate(m, features);
  lap('decode');
  const ir = translate(m, features);
  lap('translate');
  return compileMid(m, ir, opts, times);
}

/** a module of mid (`m` describes everything around its code: types, imports, globals, memory, data, exports) */
export function compileMid(m: WasmModule, ir: ModuleOf<MidIR>, opts: CompileOptions = {}, times: Record<string, number> = {}): Compiled {
  const features = opts.features ?? WASM2;
  const lap = stopwatch(times);
  const verify = () => void (opts.verify && ir.apply(tk.std.verifySSA));
  verify();
  ir.apply(legalizeMid);
  verify();
  lap('legalize');
  if (opts.opt !== false) {
    ir.apply(hoistConstants);
    verify();
    lap('hoist');
    if (opts.vectorize !== false) {
      ir.apply(vectorizeLoops);
      verify();
      lap('vectorize');
    }
    ir.apply(unrollLoops);
    verify();
    lap('unroll');
    // small return blocks once per incoming edge, so that a path without calls can return without the frame (x86-64's
    // shrink-wrapping, x64/shrink.ts; RV32's prepare.ts runs the same pass)
    if (opts.target !== 'a64') {
      duplicateReturns(ir);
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
  const lay = layout(m);
  const a64 = opts.target === 'a64';
  const sel = (a64 ? makeSelectA64 : makeSelect)({ meta: ir.meta as ModuleMeta, layout: lay, sym: funcSymbol, fold: opts.opt !== false });
  const mir = sel.run(ir);
  if (opts.verify) mir.apply(tk.std.verifySSA);
  lap('select');
  const { asm, stats } = (a64 ? emitModuleA64 : emitModule)(m, mir, lay, { features, cExports: opts.cExports, initSymbol: opts.initSymbol, name: opts.name });
  lap('allocate+emit');
  return { asm, module: m, stats, times };
}
