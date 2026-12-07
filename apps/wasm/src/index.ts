// index.ts — the public API of @go-go-golems/ctk-wasm, for other applications in this repository (apps/c compiles C
// to modules that this package decodes, validates, interprets and compiles). It only re-exports; no node APIs are
// reachable from here (the node side, `cc` and shared objects, is the subpath export `@go-go-golems/ctk-wasm/native`).
// The IR, its semantics, the instruction set and the module description are @go-go-golems/ctk-mid's.

export { decode } from './binary.ts';
export type { DecodeOptions } from './binary.ts';
export { validate } from './validate.ts';
export { translate } from './translate.ts';
export { FuncInst, Global, Instance, LinkError, Memory, PAGE, Table, compile, hostFunc, instantiate, invoke, limits } from './runtime.ts';
export type { Compiled, Extern, HostFn, Resolver } from './runtime.ts';
export { compileMid, compileWasm } from './backend/compile.ts';
export { codeSize, encode } from './encode.ts';
export { W, CONSTS, instrText, isConst, printTree, resultType, treeConstOf } from './backend/wasm/wtree.ts';
export type { Node } from './backend/wasm/wtree.ts';
export { emitTree, locOf } from './backend/wasm/emit.ts';
export { emitFunction as emitWasmFunction, emitModule as emitWasmModule, roundTrip } from './backend/wasm/pipeline.ts';
export type { EmitOptions as WasmEmitOptions, EmittedWasm, WasmFuncStats } from './backend/wasm/pipeline.ts';
export { irreducibleRegion, isReducible, makeReducible } from './backend/wasm/reducible.ts';
export type { ReducibleOptions, ReducibleStats } from './backend/wasm/reducible.ts';
export type { EmitHooks, EmittedFunc } from './backend/wasm/emit.ts';
export type { CompileOptions, Compiled as NativeCompiled } from './backend/compile.ts';
