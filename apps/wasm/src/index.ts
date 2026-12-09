// index.ts — the public API of @go-go-golems/ctk-wasm, for other applications in this repository (apps/c compiles C
// to modules that this package decodes, validates, interprets and compiles). It only re-exports; no node APIs are
// reachable from here (the node side, `cc` and shared objects, is the subpath export `@go-go-golems/ctk-wasm/native`).
// Running a program as a WASI command is under subpath exports too: `/wasi` (the host), `/run/interp` and
// `/run/profile` (node-free), `/run/native` (node).
// The IR, its semantics, the instruction set and the module description are @go-go-golems/ctk-mid's; the backends of
// mid (x86-64, AArch64, RV32, Wasm and its encoder) are @go-go-golems/ctk-backend's. What starts from a Wasm binary is
// here: `compileWasm` (to assembler text) and `roundTrip` (through the structurizer); `compileRv32Image` is
// src/rv32/compile.ts.

export { decode } from './binary.ts';
export type { DecodeOptions } from './binary.ts';
export { validate } from './validate.ts';
export { translate } from './translate.ts';
export type { TranslateOptions } from './translate.ts';
export { FuncInst, Global, Instance, LinkError, Memory, PAGE, Table, Tag, compile, hostFunc, instantiate, invoke, limits } from './runtime.ts';
export type { Compiled, Extern, HostFn, MidProgram, Resolver } from './runtime.ts';
export { compileWasm, roundTrip } from './compile.ts';
export type { WasmCompileOptions } from './compile.ts';
export { WasmException } from '@go-go-golems/ctk-mid';
