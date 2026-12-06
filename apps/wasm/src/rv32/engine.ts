// engine.ts — the spec runner's engine for RV32 legalization: a module is decoded, validated and translated as for the
// interpreter, prepared as the backend prepares it (prepare.ts: unrolling, bounds checks and their optimization),
// legalized (legalize.ts), and run on the toolkit's interpreter in its legalized form, in strict mode (an access out of
// bounds that no check covered is an error, so a check removed wrongly shows).
//
// The runtime (runtime.ts: instantiation, linking, tables, globals, traps, the start function) is reused unchanged. It
// uses a compiled module's `ir` only through `ir.run(name, args, instance)` and `ir.meta`, so the engine gives it a
// LegalModule: its `run` takes and returns Wasm values and converts them to and from pairs at the boundary
// (boundary.ts). Inside the legalized code, calls between functions of the same instance pass pairs directly.

import type { Module, ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { WasmIR } from '../ir.ts';
import type { Features, FuncType } from '../module.ts';
import { UnsupportedError, WASM2, usesSimd } from '../module.ts';
import { compile } from '../runtime.ts';
import type { Compiled } from '../runtime.ts';
import { fromLegal, toLegal } from './boundary.ts';
import type { Split } from './boundary.ts';
import { STAGES, legalize } from './legalize.ts';
import type { LegalizeOptions, Stage } from './legalize.ts';
import { afterLegalize, prepareRv32 } from './prepare.ts';
import type { PrepareOptions } from './prepare.ts';

/** what an instance runs: a legalized module behind Wasm's types */
export class LegalModule {
  declare legal: Module<any>;
  declare split: Split;
  declare meta: any;
  declare types: Map<string, FuncType>;
  constructor(legal: Module<any>) {
    this.legal = legal;
    this.split = new Set(legal.meta.split ?? []);
    this.meta = legal.meta;
    this.types = new Map();
    const names: string[] = legal.meta.fnNames,
      fts: FuncType[] = legal.meta.funcTypes;
    for (let i = legal.meta.imports; i < names.length; i++) this.types.set(names[i], fts[i]);
  }
  /** call a function with Wasm values; returns its results as Wasm values */
  run(name: string, args: unknown[], ctx: unknown): unknown[] {
    const t = this.types.get(name);
    if (!t) throw new Error(`no legalized function ${name}`);
    const r = this.legal.run(name, toLegal(t.params, args, this.split), ctx as any) as unknown[];
    return fromLegal(t.results, r, this.split);
  }
  /** a pass on the legalized module (the runner checks every module with tk.std.verifySSA) */
  apply(pass: { applyTo(m: any): unknown }): this {
    this.legal.apply(pass as any);
    return this;
  }
}

/** compile for the RV32-legalization engine: the `compile` of runtime.ts, the IR passes, then legalize */
export function compileRv32(bytes: Uint8Array, features: Features = WASM2, opts: LegalizeOptions & { prepare?: PrepareOptions } = {}): Compiled {
  const c = compile(bytes, features);
  // SIMD (CTK-009) is in the front end and the interpreter; RV32 legalization refuses it until phase S3
  if (usesSimd(c.module)) throw new UnsupportedError('SIMD (v128) is not supported by RV32 legalization yet');
  prepareRv32(c.ir, opts.prepare);
  const legal = legalize(c.ir, opts);
  if (!opts.upTo) afterLegalize(legal, opts.prepare);
  return { module: c.module, ir: new LegalModule(legal) as unknown as ModuleOf<WasmIR>, features };
}

/**
 * The engine as the spec runner takes it (`npm run spec:rv32`; `--no-opt` gives `{ opt: false }`). RV32_STAGE in the
 * environment stops legalization after a stage (copy, i64, f64, f32; div is the whole of it), to find which pass breaks
 * a script.
 */
export const rv32Engine = (prepare: PrepareOptions = {}) => ({
  compile: (bytes: Uint8Array, features: Features): Compiled => {
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.RV32_STAGE;
    if (env && !(STAGES as readonly string[]).includes(env)) throw new Error(`RV32_STAGE=${env}: stages are ${STAGES.join(', ')}`);
    return compileRv32(bytes, features, { upTo: env as Stage | undefined, prepare });
  },
});
