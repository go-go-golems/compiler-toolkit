// index-rv32.ts — the RV32 side of @go-go-golems/ctk-wasm for other applications in this repository (the subpath export
// `@go-go-golems/ctk-wasm/rv32`): the RV32 backend (a module to a code image), the emulator runtime that loads and runs
// images on packages/rv32's emulator, and the P4 cycle model with the board's f64 helper costs. Only re-exports, kept
// apart from index.ts so that importing the interpreter does not load the backend and its helper library. No node APIs.

export { compileRv32Image, compileRv32Module } from './backend/rv32/compile.ts';
export type { CompileRv32Options, CompiledRv32 } from './backend/rv32/compile.ts';
export { EmuRuntime, HOST_LAYOUT, LinkError32, P4_LAYOUT, PAGE, STEP_LIMIT, TRAP_MESSAGES, Trap32 } from './backend/rv32/emu.ts';
export type { EmuLayout, Extern32, Instance32, Mem32, Resolver32 } from './backend/rv32/emu.ts';
export type { ImageMeta } from './backend/rv32/module.ts';
export { ROM_F64_HOOKS, stubF64Helpers } from './backend/rv32/rom-f64.ts';
export { CycleModel, P4_V1, disasm, readImage } from '@go-go-golems/rv32';
export type { CycleCounters, Machine } from '@go-go-golems/rv32';
