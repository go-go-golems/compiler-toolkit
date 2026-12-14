// index.ts — the public API of @go-go-golems/ctk-backend, the backends of mid: here the native targets, x86-64 (System V)
// and AArch64 (AAPCS64), a module of mid with its module description to GNU assembler text. The RV32 backend is the
// subpath `@go-go-golems/ctk-backend/rv32` and the Wasm emitter `@go-go-golems/ctk-backend/wasm`, kept apart so that
// importing one target loads none of the others (RV32's helper library above all). Only re-exports; no node APIs
// (assembling and linking the text is ctk-run's native/build.ts). Front ends give mid: apps/wasm translates Wasm
// binaries (its `compileWasm` is decode, validate, translate, then `compileMid`), apps/c lowers C.

export { compileMid, nativePreparation, streamX64 } from './compile.ts';
export type { CompileOptions, Compiled, NativeTarget } from './compile.ts';
export type { FunctionStats } from './x64/module.ts';
export { stopwatch } from './common/stopwatch.ts';
/** x86-64's plan for an i8x16.shuffle (pshufb, palignr, …), which apps/wasm's SIMD tests check */
export { shufflePlan } from './x64/simd.ts';
