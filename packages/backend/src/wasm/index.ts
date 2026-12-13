// wasm/index.ts — `@go-go-golems/ctk-backend/wasm`, WebAssembly as a target of mid (CTK-015 phase 2): a mid module to
// Wasm functions (pipeline.ts: reducibility, stackify, out of SSA, structuring to wasm trees, emission) and a module
// description to bytes (encode.ts). apps/wasm's `roundTrip` (Wasm → mid → Wasm, the structurizer's gate) and the C and
// JavaScript frontends use this backend. Only re-exports; no node APIs.

export { emitFunction, emitModule, wasmBinary } from './pipeline.ts';
export type { EmitOptions, EmittedWasm, WasmFuncStats } from './pipeline.ts';
export { codeSize, encode } from './encode.ts';
export { W, CONSTS, instrText, isConst, printTree, resultType, treeConstOf } from './wtree.ts';
export type { Node } from './wtree.ts';
export { emitTree, locOf } from './emit.ts';
export type { EmitHooks, EmittedFunc } from './emit.ts';
export { irreducibleRegion, isReducible, makeReducible } from './reducible.ts';
export type { ReducibleOptions, ReducibleStats } from './reducible.ts';
