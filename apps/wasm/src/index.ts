// index.ts — the public API of @go-go-golems/ctk-wasm, for other applications in this repository (apps/c compiles C
// to modules that this package decodes, validates, interprets and compiles). It only re-exports; no node APIs are
// reachable from here (the node side, `cc` and shared objects, is the subpath export `@go-go-golems/ctk-wasm/native`).

export { decode } from './binary.ts';
export type { DecodeOptions } from './binary.ts';
export { validate } from './validate.ts';
export { translate } from './translate.ts';
export {
  CompileError,
  WASM1,
  WASM2,
  funcTypes,
  funcTypeText,
  sameFuncType,
} from './module.ts';
export type {
  BlockType,
  Data,
  Elem,
  Export,
  ExternKind,
  Features,
  Func,
  FuncType,
  Global as GlobalDef,
  GlobalType,
  Import,
  ImportDesc,
  Instr,
  Limits,
  MemType,
  NumType,
  RefType,
  TableType,
  ValType,
  WasmModule,
} from './module.ts';
export { OPS, FC_OPS, SIGS, LOADS, STORES } from './opcodes.ts';
export type { Imm, OpInfo, Sig } from './opcodes.ts';
export { BINARY, TRAPPING, Trap, UNARY, f32, f32bits, f64, f64bits, formatF32, formatF64 } from './numeric.ts';
export { FuncInst, Global, Instance, LinkError, Memory, PAGE, Table, compile, hostFunc, instantiate, invoke, limits } from './runtime.ts';
export type { Compiled, Extern, HostFn, Resolver } from './runtime.ts';
export { compileWasm } from './backend/compile.ts';
export type { CompileOptions, Compiled as NativeCompiled } from './backend/compile.ts';
