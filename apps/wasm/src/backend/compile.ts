// compile.ts — a Wasm binary to x86-64 assembler text: decode, validate, translate to the wasm IR, legalize (bounds
// checks, for the checked build), select, allocate, emit. The result is a string; assembling and linking it with the
// runtime is native/build.ts's job (the compiler core uses no node APIs, so it can run elsewhere).

import { decode } from '../binary.ts';
import { validate } from '../validate.ts';
import { translate } from '../translate.ts';
import type { ModuleMeta } from '../translate.ts';
import { WASM2 } from '../module.ts';
import type { Features, WasmModule } from '../module.ts';
import { layout } from './abi.ts';
import { boundsChecks } from './legalize.ts';
import { makeSelect } from './x64/select.ts';
import { emitModule, funcSymbol } from './x64/module.ts';
import type { FunctionStats } from './x64/module.ts';

export interface CompileOptions {
  features?: Features;
  /** explicit bounds checks (mem.check before every access) instead of relying on the guard region alone */
  checked?: boolean;
  /** SysV symbols for exports with C names (as the benchmark driver calls bench_run) */
  cExports?: boolean;
  /** a symbol `int name(void)` that instantiates the module (the benchmark driver's bench_init) */
  initSymbol?: string;
  name?: string;
}

export interface Compiled {
  asm: string;
  module: WasmModule;
  stats: FunctionStats[];
  /** milliseconds per stage */
  times: Record<string, number>;
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function compileWasm(bytes: Uint8Array, opts: CompileOptions = {}): Compiled {
  const features = opts.features ?? WASM2;
  const times: Record<string, number> = {};
  let t0 = now();
  const lap = (k: string) => {
    const t = now();
    times[k] = t - t0;
    t0 = t;
  };
  const m = decode(bytes, { features });
  validate(m, features);
  lap('decode');
  const ir = translate(m, features);
  lap('translate');
  if (opts.checked) ir.apply(boundsChecks);
  const lay = layout(m);
  const sel = makeSelect({ meta: ir.meta as ModuleMeta, layout: lay, sym: funcSymbol });
  const x64 = sel.run(ir);
  lap('select');
  const { asm, stats } = emitModule(m, x64, lay, { features, cExports: opts.cExports, initSymbol: opts.initSymbol, name: opts.name });
  lap('allocate+emit');
  return { asm, module: m, stats, times };
}
