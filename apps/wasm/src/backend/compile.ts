// compile.ts — a module in mid to x86-64 (or, with `target: 'a64'`, AArch64) assembler text: optimize it (mid's passes),
// legalize the bounds checks (the checked build), select, allocate, emit (`compileModule`). A Wasm binary gets there
// through decode, validate and translate (`compileWasm`); a front end that lowers to mid (ctk-c) calls compileModule
// with its module description (a WasmModule whose code section is not read) and its mid module. With `verify`,
// tk.std.verifySSA checks the IR after translation and after each IR pass, and the machine IR after selection. The
// result is a string; assembling and linking it with the runtime is native/build.ts's job (the compiler core uses no
// node APIs, so it can run elsewhere).

import { decode } from '../binary.ts';
import { validate } from '../validate.ts';
import { translate } from '../translate.ts';
import { WASM2, boundsChecks, checkOpt, unrollLoops, vectorizeLoops } from '@go-go-golems/ctk-mid';
import type { Features, ModuleMeta, WasmIR, WasmModule } from '@go-go-golems/ctk-mid';
import { layout } from './abi.ts';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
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

/** a module to compile: its description (the code section is not read) and its functions in mid */
export interface MidInput {
  module: WasmModule;
  ir: ModuleOf<WasmIR>;
}

/** a Wasm binary: decoded, validated, translated to mid, then compileModule */
export function compileWasm(bytes: Uint8Array, opts: CompileOptions = {}): Compiled {
  const features = opts.features ?? WASM2;
  const t0 = now();
  const m = decode(bytes, { features });
  validate(m, features);
  const t1 = now();
  const ir = translate(m, features);
  const t2 = now();
  const c = compileModule({ module: m, ir }, opts);
  return { ...c, times: { decode: t1 - t0, translate: t2 - t1, ...c.times } };
}

/** a module in mid to assembler text; the module's functions are optimized and lowered in place */
export function compileModule(input: MidInput, opts: CompileOptions = {}): Compiled {
  const features = opts.features ?? WASM2;
  const times: Record<string, number> = {};
  let t0 = now();
  const lap = (k: string) => {
    const t = now();
    times[k] = t - t0;
    t0 = t;
  };
  const { module: m, ir } = input;
  const verify = () => void (opts.verify && ir.apply(tk.std.verifySSA));
  verify();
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
