// rv32emu.ts — the third engine: a WASI command compiled by ctk-backend's RV32 backend (compileRv32Mid) to an RV32 code
// image, loaded by the backend's emulator runtime (EmuRuntime) and run on packages/rv32's emulator, with the same WASI
// host as the interpreter (wasi-host.ts) reading and writing the instance's linear memory in the emulator. Optionally on the
// P4 cycle model (CycleModel(P4_V1), the board's memory map, the f64 helpers at the board's measured costs), which
// also counts cycles and instructions. Node-free.

import { EmuRuntime, P4_LAYOUT, Trap32, compileRv32Mid, stubF64Helpers } from '@go-go-golems/ctk-backend/rv32';
import type { CompileRv32Options, EmuLayout, Instance32 } from '@go-go-golems/ctk-backend/rv32';
import { CycleModel, P4_V1 } from '@go-go-golems/rv32';
import type { FuncType } from '@go-go-golems/ctk-mid';
import { TRAP_EXIT, WasiExit, wasiHost } from '@go-go-golems/ctk-wasm/wasi';
import { profileFuncs, profileOf } from '@go-go-golems/ctk-wasm/run/profile';
import type { MidProgram } from '@go-go-golems/ctk-wasm';
import type { WasiOptions, WasiResult } from '@go-go-golems/ctk-wasm/wasi';

/** the board's map as CTK-007's model scripts have it: code in PSRAM (the firmware's code arena), memories in PSRAM */
export const BOARD_LAYOUT: EmuLayout = { ...P4_LAYOUT, code: [0x4b000000, 0x4c000000], mems: [0x48000000, 0x4b000000] };

export interface Rv32EmuOptions extends WasiOptions {
  /** options of compileRv32Mid (default: its defaults, every optimization on) */
  compile?: CompileRv32Options;
  /** run on the P4 cycle model (slower); the result then has cycles and instret */
  model?: boolean;
  /** with `model`: cycles per call of the f64 helpers, as the board measured them (CTK-007 various/r4-model/rom-f64-cycles.json) */
  romF64?: Record<string, number>;
  /** instructions before the run is abandoned (default: EmuRuntime's, 2e9) */
  stepLimit?: number;
  /** the emulator's ilp32f calling-convention checks at every call and return (default: on, except on the model) */
  checks?: boolean;
}

export interface Rv32EmuResult extends WasiResult {
  /** bytes of RV32 code in the image */
  codeBytes: number;
  /** with `model`: the run's cycles and retired instructions on the P4 cycle model */
  cycles?: number;
  instret?: number;
}

/** run a WASI command (a program exporting `_start`) compiled to RV32, on the emulator */
export function runRv32Emu(prog: MidProgram, opts: Rv32EmuOptions = {}): Rv32EmuResult {
  // the backend optimizes and legalizes the module in place: it gets a copy, the program stays as it is
  const out = compileRv32Mid(prog.module, prog.ir.clone(), opts.compile);
  let stdout = '';
  let stderr = '';
  const latin1 = (b: Uint8Array) => {
    let s = '';
    for (const c of b) s += String.fromCharCode(c);
    return s;
  };
  const host = wasiHost({
    ...opts,
    write:
      opts.write ??
      ((fd, b) => {
        if (fd === 1) stdout += latin1(b);
        else stderr += latin1(b);
      }),
  });
  const rt = new EmuRuntime({ checks: opts.checks ?? !opts.model, layout: opts.model ? BOARD_LAYOUT : undefined });
  if (opts.stepLimit) rt.stepLimit = opts.stepLimit;
  let cm: CycleModel | null = null;
  if (opts.model) {
    cm = new CycleModel(rt.m, P4_V1);
    if (opts.romF64) stubF64Helpers(cm, opts.romF64);
    const model = cm;
    rt.exec = l => model.run(l);
  }
  // the interpreter's host functions take i32 as numbers and i64 as bigints (an f64 as its bits, a bigint); the
  // emulator's take and give bits
  const adapt = (type: FuncType, f: (a: unknown[]) => unknown[]) => (args: bigint[]) =>
    f(args.map((b, i) => (type.params[i] === 'i64' ? BigInt.asIntN(64, b) : Number(BigInt.asIntN(32, b))))).map((v, i) =>
      type.results[i] === 'i64' || type.results[i] === 'f64' ? BigInt.asUintN(64, v as bigint) : BigInt((v as number) >>> 0),
    );
  const inst: Instance32 = rt.instantiate(out.image, (module, name) => {
    const h = module === 'wasi_snapshot_preview1' ? host.funcs[name] : module === 'ctk_profile' && opts.profile ? profileFuncs[name] : undefined;
    return h ? { kind: 'func', value: rt.hostFunc(h.type, adapt(h.type, h.f)) } : undefined;
  });
  host.bindBytes(() => {
    if (!inst.mem) throw new Error('rv32emu: the program has no memory');
    return inst.mem.region.bytes;
  });
  const start = inst.exports.get('_start');
  if (!start || start.kind !== 'func') throw new Error('rv32emu: the module exports no _start function');
  const c0 = cm?.counters();
  const counts = (): { cycles?: number; instret?: number } => {
    if (!cm || !c0) return {};
    const c1 = cm.counters();
    return { cycles: c1.cycles - c0.cycles, instret: c1.instret - c0.instret };
  };
  const codeBytes = out.assembled.bytes.length;
  let code = 0;
  const profile = () => (opts.profile ? { profile: profileOf(opts.profile, host.memory()) } : {});
  try {
    rt.call(start.value, []);
  } catch (x) {
    if (x instanceof WasiExit) code = x.code;
    else if (x instanceof Trap32) {
      const msg = `wasm trap: ${x.message}\n`;
      if (opts.write) opts.write(2, new TextEncoder().encode(msg));
      else stderr += msg;
      return { code: TRAP_EXIT, trap: x.message, stdout, stderr, codeBytes, ...counts(), ...profile() };
    } else throw x;
  }
  return { code, stdout, stderr, codeBytes, ...counts(), ...profile() };
}
