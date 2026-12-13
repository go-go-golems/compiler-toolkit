// rv32/index.ts — `@go-go-golems/ctk-backend/rv32`, the RV32 backend for the ESP32-P4 (RV32IMFC, ilp32f): a module of
// mid with its module description to a packages/rv32 code image (`compileRv32Mid`), the emulator runtime that loads and
// runs images on packages/rv32's emulator, the image ABI the P4 firmware's loader shares, and the f64 helpers. The
// RV32 legalization (legal/: the `wasm-rv32` IR, whose ops all have an eval) is exported too, for an engine that runs
// legalized modules on an interpreter (apps/wasm's rv32/engine.ts) and for its tests. Only re-exports; no node APIs.

export { compileRv32Mid } from './compile.ts';
export type { CompileRv32Options, CompiledRv32 } from './compile.ts';
export type { Made } from './emit.ts';
export { stopwatch } from '../common/stopwatch.ts';
// the emulator runtime and the image ABI
export { EmuRuntime, HOST_LAYOUT, LinkError32, P4_LAYOUT, PAGE, STEP_LIMIT, TRAP_MESSAGES, Trap32 } from './emu.ts';
export type { EmuLayout, Extern32, Instance32, Mem32, Resolver32 } from './emu.ts';
export { RV32_ABI_HASH } from './module.ts';
export type { ImageMeta } from './module.ts';
export { TRAP } from './abi.ts';
// the f64 helpers: their table, the library the emulator maps, and the board ROM's
export { HELPERS } from './legal/helpers.ts';
export { HELPERS_LIB } from './helpers-lib.ts';
export { ROM_F64_HOOKS, stubF64Helpers } from './rom-f64.ts';
// the legalization, and the IR passes before it
export { LEGAL_OPS, STAGES, legalize } from './legal/legalize.ts';
export type { LegalizeOptions, Stage } from './legal/legalize.ts';
export { afterLegalize, prepareRv32 } from './legal/prepare.ts';
export type { PrepareOptions } from './legal/prepare.ts';
export { WasmRv32 } from './legal/ir.ts';
export type { LegalContext, LegalRunner } from './legal/ir.ts';
export { fromLegal, toLegal } from './legal/boundary.ts';
export type { Split } from './legal/boundary.ts';
// the passes' case tables (each lowered op and its replacement), which the legalization's tests run one by one
export { I64_CASES } from './legal/i64.ts';
export { F64_CASES } from './legal/f64.ts';
export { V128_CASES, V128_LOWERED, hasV128 } from './legal/v128.ts';
export { BIT_FIXES, DIV_FIXES, F32_FIXES } from './legal/fixups.ts';
