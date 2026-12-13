// engine.ts — the spec runner's engine for RV32 legalization: a module is decoded, validated and translated as for the
// interpreter, prepared as the backend prepares it (@go-go-golems/ctk-backend/rv32's prepareRv32: unrolling, bounds
// checks and their optimization), legalized (its `legalize`), and run on the toolkit's interpreter in its legalized
// form, in strict mode (an access out of bounds that no check covered is an error, so a check removed wrongly shows).
//
// The runtime (runtime.ts: instantiation, linking, tables, globals, traps, the start function) is reused unchanged. It
// uses a compiled module's `ir` only through `ir.run(name, args, instance)`, `ir.meta` and `ir.fn(name).meta`, so the
// engine gives it a LegalModule: its `run` takes and returns Wasm values and converts them to and from pairs at the boundary
// (the backend's legal/boundary.ts). Inside the legalized code, calls between functions of the same instance pass pairs
// (and a v128's four words) directly: the legalized IR's call evals ask the LegalModule (its LegalRunner), whose `call`
// and `callIndirect` are here because they need this interpreter's runtime.

import type { Module, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { WASM2, sameFuncType, trap } from '@go-go-golems/ctk-mid';
import type { MidIR, Features, FuncType, MidProgram } from '@go-go-golems/ctk-mid';
import { STAGES, afterLegalize, fromLegal, legalize, prepareRv32, toLegal } from '@go-go-golems/ctk-backend/rv32';
import type { LegalRunner, LegalizeOptions, PrepareOptions, Split, Stage } from '@go-go-golems/ctk-backend/rv32';
import { compile } from '../compile.ts';
import { FuncInst, invoke } from '@go-go-golems/ctk-run';
import type { Instance } from '@go-go-golems/ctk-run';

/**
 * Call a function with legalized arguments; returns the legalized results. A function of the same instance runs
 * directly; any other (an import, a host function, a function of another instance) is called through the runtime with
 * Wasm values, converted at the boundary.
 */
function callLegal(ctx: Instance, f: FuncInst, args: unknown[]): unknown[] {
  const self = ctx.ir as unknown as LegalModule;
  if (f.instance === ctx && !f.host) return self.legal.run(f.fnName, args, ctx);
  const results = invoke(f, fromLegal(f.type.params, args, self.split));
  return toLegal(f.type.results, results, self.split);
}

/** what an instance runs: a legalized module behind Wasm's types; the legalized IR's calls go through it (LegalRunner) */
export class LegalModule implements LegalRunner {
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
  /** the legalized IR's `call`: function `func` of the instance */
  call(ctx: unknown, func: number, args: unknown[]): unknown[] {
    const c = ctx as Instance;
    return callLegal(c, c.funcs[func], args);
  }
  /** the legalized IR's `call_indirect`: the function at index k of a table, which must have the module's type `sig` */
  callIndirect(ctx: unknown, table: number, sig: number, k: number, args: unknown[]): unknown[] {
    const c = ctx as Instance;
    const t = c.tables[table];
    if (k >= t.size) trap(`undefined element ${k}`);
    const f = t.elems[k];
    if (f === null) trap(`uninitialized element ${k}`);
    if (!(f instanceof FuncInst) || !sameFuncType(f.type, c.module.types[sig])) trap('indirect call type mismatch');
    return callLegal(c, f as FuncInst, args);
  }
  /** a function of the legalized module (the runtime reads its `meta`) */
  fn(name: string): { meta: any } {
    return this.legal.fn(name);
  }
  /** a pass on the legalized module (the runner checks every module with tk.std.verifySSA) */
  apply(pass: { applyTo(m: any): unknown }): this {
    this.legal.apply(pass as any);
    return this;
  }
}

/** compile for the RV32-legalization engine: the `compile` of runtime.ts, the IR passes, then legalize */
export function compileRv32(bytes: Uint8Array, features: Features = WASM2, opts: LegalizeOptions & { prepare?: PrepareOptions } = {}): MidProgram {
  const c = compile(bytes, features, { unwind: false });
  prepareRv32(c.ir, opts.prepare);
  const legal = legalize(c.ir, opts);
  if (!opts.upTo) afterLegalize(legal, opts.prepare);
  return { module: c.module, ir: new LegalModule(legal) as unknown as ModuleOf<MidIR>, features };
}

/**
 * The engine as the spec runner takes it (`npm run spec:rv32`; `--no-opt` gives `{ opt: false }`). RV32_STAGE in the
 * environment stops legalization after a stage (copy, i64, f64, f32; div is the whole of it), to find which pass breaks
 * a script.
 */
export const rv32Engine = (prepare: PrepareOptions = {}) => ({
  compile: (bytes: Uint8Array, features: Features): MidProgram => {
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.RV32_STAGE;
    if (env && !(STAGES as readonly string[]).includes(env)) throw new Error(`RV32_STAGE=${env}: stages are ${STAGES.join(', ')}`);
    return compileRv32(bytes, features, { upTo: env as Stage | undefined, prepare });
  },
});
