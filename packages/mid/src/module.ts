// module.ts — a decoded WebAssembly module, as the decoder (binary.ts) produces it and the validator
// (validate.ts), the translator (translate.ts) and the runtime (runtime.ts) read it. It follows the spec's abstract
// syntax: indices are numbers, function bodies are flat instruction lists with their `else` and `end` markers kept,
// and constant expressions are instruction lists too.

import type { V128 } from './simd.ts';

export type NumType = 'i32' | 'i64' | 'f32' | 'f64';
export type HeapType = 'func' | 'extern' | 'exn' | number;
export type BasicRefType = 'funcref' | 'externref' | 'exnref';
export type RefType = BasicRefType | `(ref ${HeapType})` | `(ref null ${number})`;
export type ValType = NumType | 'v128' | RefType;

export interface FuncType {
  params: ValType[];
  results: ValType[];
  declaration?: { size: number; final: boolean; supers: number[] };
  /** Identity of the closed function type, assigned after validation when its shape needs more than the simple signature. */
  canonical?: string;
}
export interface Limits {
  min: number;
  max?: number;
}
export interface TableType {
  elem: RefType;
  limits: Limits;
}
export interface MemType {
  limits: Limits;
}
export interface GlobalType {
  type: ValType;
  mutable: boolean;
}

export type ImportDesc =
  | { kind: 'func'; type: number }
  | { kind: 'table'; table: TableType }
  | { kind: 'memory'; mem: MemType }
  | { kind: 'global'; global: GlobalType }
  | { kind: 'tag'; type: number };
export interface Import {
  module: string;
  name: string;
  desc: ImportDesc;
}
export type ExternKind = ImportDesc['kind'];
export interface Export {
  name: string;
  kind: ExternKind;
  index: number;
}

/** a block type: none, one value type, or a type index (multi-value) */
export type BlockType = null | ValType | number;

/**
 * One instruction. `op` is the mnemonic as the spec writes it (`i32.add`, `br_table`, `memory.init`); the immediates
 * are in the fields below, named for what they hold. Structured instructions are flat: `block`, `loop` and `if` are
 * followed by their body, then `else` (for an `if`) and `end`.
 */
export interface CatchClause {
  kind: 'catch' | 'catch_ref' | 'catch_all' | 'catch_all_ref';
  tag?: number;
  label: number;
}

export interface Instr {
  /** try_table's handlers, in matching order */
  catches?: CatchClause[];
  op: string;
  /** block, loop, if */
  bt?: BlockType;
  /** the first index immediate: a local, global, function, label, type, table, element or data segment */
  x?: number;
  /** a second index: call_indirect's table, table.copy's source, table.init's table */
  y?: number;
  /** br_table's labels, without the default (which is `x`) */
  labels?: number[];
  /** memarg: log2 of the alignment, and the offset */
  align?: number;
  offset?: number;
  /** i32.const: a signed 32-bit number; i64.const: a signed 64-bit BigInt; f32.const: bits (u32); f64.const: bits (u64
   * BigInt); v128.const: a V128 (simd.ts) */
  value?: number | bigint | V128;
  /** a SIMD lane index: extract_lane, replace_lane, load_lane, store_lane */
  lane?: number;
  /** i8x16.shuffle's 16 lane indices */
  lanes?: number[];
  /** select's explicit result types; ref.null's type */
  types?: ValType[];
  ref?: RefType;
  /** the byte offset in the module, for messages */
  at?: number;
}

export interface Func {
  /** its type index */
  type: number;
  /** the declared locals, after the parameters */
  locals: ValType[];
  body: Instr[];
}
export interface Global {
  type: GlobalType;
  init: Instr[];
}
export type SegmentMode = 'passive' | 'active' | 'declarative';
export interface Elem {
  type: RefType;
  mode: SegmentMode;
  table: number;
  offset?: Instr[];
  /** one constant expression per element */
  init: Instr[][];
}
export interface Data {
  mode: 'passive' | 'active';
  memory: number;
  offset?: Instr[];
  bytes: Uint8Array;
}

export interface WasmModule {
  types: FuncType[];
  imports: Import[];
  /** the type index of each function the module defines (the function section) */
  funcs: number[];
  tables: TableType[];
  mems: MemType[];
  globals: Global[];
  /** type indices of the defined tags, after any imported tags */
  tags: number[];
  exports: Export[];
  start: number | null;
  elems: Elem[];
  dataCount: number | null;
  /** the bodies of the functions the module defines, in the order of `funcs` */
  codes: Func[];
  datas: Data[];
  /** from the custom "name" section, if it parses: function index to name */
  names: Map<number, string>;
  customs: { name: string; bytes: Uint8Array }[];
}

/** The proposals a module may use beyond Wasm 1.0. The v1 spec suite runs with none of them, the v2 suite with all. */
export interface Features {
  signExtension: boolean;
  saturatingFloatToInt: boolean;
  multiValue: boolean;
  bulkMemory: boolean;
  referenceTypes: boolean;
  /** 128-bit SIMD: the v128 type and the 0xFD instructions */
  simd: boolean;
  exceptionHandling: boolean;
  tailCalls: boolean;
  typedFunctionReferences: boolean;
}
export const WASM1: Features = {
  signExtension: false,
  saturatingFloatToInt: false,
  multiValue: false,
  bulkMemory: false,
  referenceTypes: false,
  simd: false,
  exceptionHandling: false,
  tailCalls: false,
  typedFunctionReferences: false,
};
export const WASM2: Features = {
  signExtension: true,
  saturatingFloatToInt: true,
  multiValue: true,
  bulkMemory: true,
  referenceTypes: true,
  simd: true,
  exceptionHandling: false,
  tailCalls: false,
  typedFunctionReferences: false,
};
/** The Wasm 3.0 features implemented by this toolkit. */
export const WASM3: Features = { ...WASM2, exceptionHandling: true, tailCalls: true, typedFunctionReferences: true };

/** A malformed binary (assert_malformed), an invalid module (assert_invalid), or a failed link (assert_unlinkable). */
export class CompileError extends Error {
  declare kind: 'malformed' | 'invalid';
  constructor(kind: 'malformed' | 'invalid', message: string) {
    super(message);
    this.kind = kind;
    this.name = kind === 'malformed' ? 'MalformedError' : 'ValidationError';
  }
}
export const malformed = (msg: string): CompileError => new CompileError('malformed', msg);
/**
 * A valid module that an engine cannot run (a backend without SIMD): not a failure of the module, and not a test
 * failure either; the spec runners count it as "unsupported".
 */
export class UnsupportedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsupportedError';
  }
}
export const invalid = (msg: string): CompileError => new CompileError('invalid', msg);

/** the types of the module's function index space: imported functions first */
export function funcTypes(m: WasmModule): FuncType[] {
  const out: FuncType[] = [];
  for (const im of m.imports) if (im.desc.kind === 'func') out.push(m.types[im.desc.type]);
  for (const t of m.funcs) out.push(m.types[t]);
  return out;
}
export function importCount(m: WasmModule, kind: ExternKind): number {
  return m.imports.filter(i => i.desc.kind === kind).length;
}
export function tableTypes(m: WasmModule): TableType[] {
  const out: TableType[] = [];
  for (const im of m.imports) if (im.desc.kind === 'table') out.push(im.desc.table);
  return out.concat(m.tables);
}
export function memTypes(m: WasmModule): MemType[] {
  const out: MemType[] = [];
  for (const im of m.imports) if (im.desc.kind === 'memory') out.push(im.desc.mem);
  return out.concat(m.mems);
}
export function globalTypes(m: WasmModule): GlobalType[] {
  const out: GlobalType[] = [];
  for (const im of m.imports) if (im.desc.kind === 'global') out.push(im.desc.global);
  return out.concat(m.globals.map(g => g.type));
}
export function tagTypeIndices(m: WasmModule): number[] {
  const out: number[] = [];
  for (const im of m.imports) if (im.desc.kind === 'tag') out.push(im.desc.type);
  return out.concat(m.tags);
}
export const isNum = (t: ValType): t is NumType => t === 'i32' || t === 'i64' || t === 'f32' || t === 'f64';
export const isRef = (t: ValType): t is RefType =>
  t === 'funcref' || t === 'externref' || t === 'exnref' || t.startsWith('(ref ');

export function refType(heap: HeapType, nullable: boolean): RefType {
  if (!nullable) return `(ref ${heap})`;
  return typeof heap === 'number' ? `(ref null ${heap})` : `${heap}ref`;
}
export function refParts(type: RefType): { heap: HeapType; nullable: boolean } {
  if (!type.startsWith('(ref ')) return { heap: type.slice(0, -3) as HeapType, nullable: true };
  const x = type.slice(5, -1);
  if (x.startsWith('null ')) return { heap: Number(x.slice(5)), nullable: true };
  return { heap: x === 'func' || x === 'extern' || x === 'exn' ? x : Number(x), nullable: false };
}
/** The pointer representations used in SSA and by native array entries. */
export function eraseRefinement(type: ValType): NumType | 'v128' | BasicRefType {
  if (!type.startsWith('(ref ')) return type as NumType | 'v128' | BasicRefType;
  const { heap } = refParts(type as RefType);
  return typeof heap === 'number' ? 'funcref' : `${heap}ref`;
}
export const sameFuncType = (a: FuncType, b: FuncType): boolean =>
  a.canonical !== undefined || b.canonical !== undefined
    ? a.canonical === b.canonical
    : a.params.length === b.params.length &&
      a.results.length === b.results.length &&
      a.params.every((t, i) => t === b.params[i]) &&
      a.results.every((t, i) => t === b.results[i]);
export const funcTypeText = (t: FuncType): string => `[${t.params.join(' ')}] -> [${t.results.join(' ')}]`;

/** whether a module uses SIMD: a v128 anywhere in its types, imports, globals or locals, or a 0xFD instruction */
export function usesSimd(m: WasmModule): boolean {
  const v = (ts: readonly ValType[]) => ts.includes('v128');
  const code = (body: readonly Instr[] | undefined) => !!body?.some(i => i.op.startsWith('v128.') || /^[if](8|16|32|64)x\d+\./.test(i.op));
  return (
    m.types.some(t => v(t.params) || v(t.results)) ||
    m.imports.some(i => i.desc.kind === 'global' && i.desc.global.type === 'v128') ||
    m.globals.some(g => g.type.type === 'v128' || code(g.init)) ||
    m.codes.some(c => v(c.locals) || code(c.body) || c.body.some(i => i.bt === 'v128' || i.types?.includes('v128'))) ||
    m.elems.some(e => code(e.offset) || e.init.some(code)) ||
    m.datas.some(d => code(d.offset))
  );
}

/** Whether a decoded module uses the exception-handling proposal. */
export function usesExceptionHandling(m: WasmModule): boolean {
  const ref = (types: ValType[]) => types.includes('exnref');
  const code = (body: Instr[]) => body.some(i =>
    i.op === 'throw' || i.op === 'throw_ref' || i.op === 'try_table' || i.op === 'try' || i.bt === 'exnref' ||
    i.ref === 'exnref' || i.types?.includes('exnref'));
  return m.tags.length > 0 ||
    m.types.some(t => ref(t.params) || ref(t.results)) ||
    m.imports.some(i => i.desc.kind === 'tag' ||
      (i.desc.kind === 'table' && i.desc.table.elem === 'exnref') ||
      (i.desc.kind === 'global' && i.desc.global.type === 'exnref')) ||
    m.tables.some(t => t.elem === 'exnref') ||
    m.globals.some(g => g.type.type === 'exnref' || code(g.init)) ||
    m.elems.some(e => e.type === 'exnref' || e.init.some(code)) ||
    m.codes.some(c => ref(c.locals) || code(c.body));
}
