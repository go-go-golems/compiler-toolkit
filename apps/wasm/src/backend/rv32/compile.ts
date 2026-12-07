// rv32/compile.ts — a module in mid to an RV32 code image (`compileRv32Module`; a Wasm binary is decoded, validated and
// translated to mid first, `compileRv32Image`): the IR passes
// (rv32/prepare.ts: unrolling, bounds checks — always, RV32 has no guard region — and the bounds-check optimization of
// opt/), RV32 legalization (../../rv32: v128 words, i64 pairs, f64 helpers, float fixups, division traps, bit counts) and constant
// hoisting, selection, native bases for loops (natbase.ts), native induction values (nativ.ts), shared native addresses (nataddr.ts), sinking (sink.ts), scheduling (sched.ts), live-range splitting for
// shrink-wrapping (wrapsplit.ts), allocation, emission, assembly. The result is bytes; loading and running an image is
// a runtime's job (emu.ts on the host emulator). No node APIs.

import { decode } from '../../binary.ts';
import { validate } from '../../validate.ts';
import { translate } from '../../translate.ts';
import { WASM2 } from '@go-go-golems/ctk-mid';
import type { Features, ModuleMeta, WasmModule } from '@go-go-golems/ctk-mid';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { Module } from '@go-go-golems/compiler-toolkit';
import type { MidInput } from '../compile.ts';
import { legalize } from '../../rv32/legalize.ts';
import { afterLegalize, prepareRv32 } from '../../rv32/prepare.ts';
import type { PrepareOptions } from '../../rv32/prepare.ts';
import { funcSymbol, layout32 } from './abi.ts';
import { makeSelect } from './select.ts';
import { nativeAddresses } from './nataddr.ts';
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
  /** pure values moved into the single-predecessor successor that holds their uses (sink.ts; default: opt) */
  sink?: boolean;
  /** split entry values at the entry's branch so that a call-free path needs no frame (wrapsplit.ts; default: opt) */
  wrapSplit?: boolean;
}

export interface CompiledRv32 extends EmittedModule {
  module: WasmModule;
  /** the selected machine IR, after allocation (tk.regs set) */
  mir: Module<any>;
  /** milliseconds per stage */
  times: Record<string, number>;
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** memory 0's declared minimum in bytes, imported or defined (0 without a memory) */
function minBytes(m: WasmModule): number {
  const im = m.imports.find(i => i.desc.kind === 'memory');
  const min = im && im.desc.kind === 'memory' ? im.desc.mem.limits.min : (m.mems[0]?.limits.min ?? 0);
  return min * 65536;
}

/** a Wasm binary: decoded, validated, translated to mid, then compileRv32Module */
export function compileRv32Image(bytes: Uint8Array, opts: CompileRv32Options = {}): CompiledRv32 {
  const features = opts.features ?? WASM2;
  const t0 = now();
  const m = decode(bytes, { features });
  validate(m, features);
  const t1 = now();
  const ir = translate(m, features);
  const t2 = now();
  const c = compileRv32Module({ module: m, ir }, opts);
  return { ...c, times: { decode: t1 - t0, translate: t2 - t1, ...c.times } };
}

/** a module in mid to an RV32 code image; the module's functions are optimized and lowered in place */
export function compileRv32Module(input: MidInput, opts: CompileRv32Options = {}): CompiledRv32 {
  const features = opts.features ?? WASM2;
  const times: Record<string, number> = {};
  let t0 = now();
  const lap = (k: string) => {
    const t = now();
    times[k] = t - t0;
    t0 = t;
  };
  const { module: m, ir } = input;
  const prep = prepareRv32(ir, opts);
  lap('ir-passes');
  const legal = legalize(ir, { verify: opts.verify ?? false });
  afterLegalize(legal, opts);
  lap('legalize');
  const layout = layout32(m);
  const sel = makeSelect({ meta: ir.meta as ModuleMeta, layout, sym: funcSymbol, minBytes: minBytes(m), checkOpt: prep.checkOpt, fold: opts.fold ?? opts.opt !== false });
  const mir = sel.run(legal);
  if (opts.natBase ?? opts.opt !== false) mir.apply(nativeBases);
  if (opts.nativ ?? opts.opt !== false) mir.apply(nativeIvs);
  if (opts.nat ?? opts.opt !== false) mir.apply(nativeAddresses);
  if (opts.sink ?? opts.opt !== false) mir.apply(sink);
  if (opts.sched ?? opts.opt !== false) mir.apply(schedule);
  if (opts.wrapSplit ?? opts.opt !== false) mir.apply(wrapSplit);
  if (opts.verify) mir.apply(tk.std.verifySSA);
  lap('select');
  const out = emitModule(m, mir, layout, features, { rvc: opts.rvc, shareChecks: opts.shareChecks ?? opts.opt !== false });
  lap('allocate+emit');
  return { ...out, module: m, mir, times };
}
