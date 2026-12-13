// Wasm bytes enter here. Execution of a translated Mid program belongs to ctk-run.
export { decode } from './binary.ts';
export type { DecodeOptions } from './binary.ts';
export { validate } from './validate.ts';
export { translate } from './translate.ts';
export type { TranslateOptions } from './translate.ts';
export { compile, compileWasm, roundTrip } from './compile.ts';
export type { WasmCompileOptions } from './compile.ts';
export { WasmException } from '@go-go-golems/ctk-mid';
