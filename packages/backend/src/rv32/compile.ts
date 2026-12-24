// rv32/compile.ts — a module of mid with its module description to an RV32 code image (`compileRv32Mid`; apps/wasm's
// `compileRv32Image` decodes, validates and translates a Wasm binary to mid first): mid's legalization to the Wasm
// subset, the IR passes
// (legal/prepare.ts: unrolling, bounds checks — always, RV32 has no guard region — and the bounds-check optimization of
// opt/), RV32 legalization (legal/: v128 words, i64 pairs, f64 helpers, float fixups, division traps, bit counts) and constant
// hoisting, selection, native bases for loops (natbase.ts), native induction values (nativ.ts), shared native addresses (nataddr.ts), static-data bases (statbase.ts), sinking (sink.ts), scheduling (sched.ts), live-range splitting for
// shrink-wrapping (wrapsplit.ts), allocation, emission, assembly. The result is bytes; loading and running an image is
// a runtime's job (emu.ts on the host emulator). No node APIs.

import { WASM2, legalizeMidWith } from '@go-go-golems/ctk-mid';
import type { Features, MidIR, ModuleMeta, WasmModule } from '@go-go-golems/ctk-mid';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { Module, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { legalize } from './legal/legalize.ts';
import { afterLegalize, prepareRv32 } from './legal/prepare.ts';
import type { PrepareOptions } from './legal/prepare.ts';
import { stopwatch } from '../common/stopwatch.ts';
import { CodeTables } from '../common/tables.ts';
import { funcSymbol, layout32 } from './abi.ts';
import { makeSelect } from './select.ts';
import { nativeAddresses } from './nataddr.ts';
import { staticDataBases } from './statbase.ts';
import { sink } from './sink.ts';
import { nativeBases } from './natbase.ts';
import { nativeIvs } from './nativ.ts';
import { schedule } from './sched.ts';
import { wrapSplit } from './wrapsplit.ts';
import { emitModule } from './module.ts';
import type { EmittedModule } from './module.ts';

export interface CompileRv32Options extends PrepareOptions {
  features?: Features;
  /** compressed instructions and relaxation (default true) */
  rvc?: boolean;
  /** check SSA after each stage (default false: the spec engine checks the result by running it) */
  verify?: boolean;
  /** fold constant address offsets into the loads' and stores' immediates (default: opt) */
  fold?: boolean;
  /** schedule loads and multiplies apart from their uses (sched.ts; default: opt) */
  sched?: boolean;
  /** leave out a check that an earlier fast test of the same register implies (emit.ts, regions; default: opt) */
  shareChecks?: boolean;
  /** accesses of one block through one address register share s11 + x (nataddr.ts; default: opt) */
  nat?: boolean;
  /** a call-free loop's accesses at invariant base + index through s11 + base, made before the loop (natbase.ts; default: opt) */
  natBase?: boolean;
  /** a call-free loop's address induction value carried as a native address (nativ.ts; default: opt) */
  nativ?: boolean;
  /** accesses at constant addresses through s11 + their upper part, shared and made before call-free loops; the
   * allocator keeps the base or folds it back (statbase.ts; default: opt) */
  statBase?: boolean;
  /** pure values moved into the single-predecessor successor that holds their uses (sink.ts; default: opt) */
  sink?: boolean;
  /** split entry values at the entry's branch so that a call-free path needs no frame (wrapsplit.ts; default: opt) */
  wrapSplit?: boolean;
  /** record what each legalized value was rebuilt from (legal/split.ts) and what each line of code was emitted for
   * (`made`), for traces (default false) */
  keepOrigins?: boolean;
}

export interface CompiledRv32 extends EmittedModule {
  module: WasmModule;
  /** the selected machine IR, after allocation (tk.regs set) */
  mir: Module<any>;
  /** milliseconds per stage */
  times: Record<string, number>;
}

/** memory 0's declared minimum in bytes, imported or defined (0 without a memory) */
function minBytes(m: WasmModule): number {
  const im = m.imports.find(i => i.desc.kind === 'memory');
  const min = im && im.desc.kind === 'memory' ? im.desc.mem.limits.min : (m.mems[0]?.limits.min ?? 0);
  return min * 65536;
}

/** a module of mid (`m` describes everything around its code: types, imports, globals, memory, data, exports) */
export function compileRv32Mid(m: WasmModule, ir: ModuleOf<MidIR>, opts: CompileRv32Options = {}, times: Record<string, number> = {}): CompiledRv32 {
  const features = opts.features ?? WASM2;
  const timer = stopwatch(times);
  // each step a toolkit pass, lowering or stage, so the toolkit's instruments (tk.instrument) see them all
  const lap = (stage: string) => timer(stage);
  ir.apply(legalizeMidWith({ goto: 'keep' }));
  const prep = prepareRv32(ir, opts);
  lap('ir-passes');
  const legal = tk.stage('legalize', () => legalize(ir, { verify: opts.verify ?? false, keepOrigins: opts.keepOrigins }));
  afterLegalize(legal, opts);
  lap('legalize');
  const layout = layout32(m);
  const codes = new CodeTables(m, ir);
  const sel = makeSelect({ meta: ir.meta as ModuleMeta, layout, sym: funcSymbol, codes, minBytes: minBytes(m), checkOpt: prep.checkOpt, fold: opts.fold ?? opts.opt !== false });
  const mir = sel.run(legal);
  if (opts.natBase ?? opts.opt !== false) mir.apply(nativeBases);
  if (opts.nativ ?? opts.opt !== false) mir.apply(nativeIvs);
  if (opts.nat ?? opts.opt !== false) mir.apply(nativeAddresses);
  if (opts.statBase ?? opts.opt !== false) mir.apply(staticDataBases);
  if (opts.sink ?? opts.opt !== false) mir.apply(sink);
  if (opts.sched ?? opts.opt !== false) mir.apply(schedule);
  if (opts.wrapSplit ?? opts.opt !== false) mir.apply(wrapSplit);
  if (opts.verify) mir.apply(tk.std.verifySSA);
  lap('select');
  const out = tk.stage('allocate+emit', () => emitModule(m, mir, layout, features, { codes, rvc: opts.rvc, shareChecks: opts.shareChecks ?? opts.opt !== false, keepOrigins: opts.keepOrigins }), mir);
  timer('allocate+emit');
  return { ...out, module: m, mir, times };
}
