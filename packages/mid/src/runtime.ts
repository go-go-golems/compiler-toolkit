// runtime.ts — what mid's evals need from a running program: the context of `module.run(fn, args, ctx)`. A load reads
// `ctx.mem0()`, `global.get` reads `ctx.globals[i].value`, a call goes through `ctx.call`, a frame moves
// `ctx.stackPointer`. mid only says what it reads;
// a runtime provides it (apps/wasm's `Instance`, which instantiates and links Wasm modules, implements it). Traps are
// thrown `Trap`s (numeric.ts), from mid's evals and from the runtime alike.

/** linear memory: what loads, stores, memory.size/grow/fill/copy and the bounds checks use */
export interface MidMemory {
  readonly u8: Uint8Array;
  readonly dv: DataView;
  /** the size in bytes */
  readonly size: number;
  readonly pages: number;
  /** grow by n pages: the old size in pages, or -1 */
  grow(n: number): number;
  /** fill n bytes at d with x; traps when out of bounds */
  fill(d: number, x: number, n: number): void;
  /** copy n bytes from s to d (they may overlap); traps when out of bounds */
  copyWithin(d: number, s: number, n: number): void;
}

/** a table of references; a reference is the runtime's own value (null for none) */
export interface MidTable {
  readonly size: number;
  get(i: number): unknown;
  set(i: number, r: unknown): void;
  /** grow by n entries of init: the old size, or -1 */
  grow(n: number, init: unknown): number;
  fill(i: number, r: unknown, n: number): void;
}

/** a global variable */
export interface MidGlobal {
  value: unknown;
}

/**
 * The interpreter's context. Indices are those of the module description (module.ts): functions, tables, globals,
 * data and element segments. Values are in the IR's representation (numeric.ts: i32 a signed number, i64 a BigInt,
 * f32 and f64 their bits, v128 a V128).
 */
export interface MidRuntime {
  /** linear memory 0 */
  mem0(): MidMemory;
  /** every load and store is covered by an explicit check (legalize.ts sets `meta.boundsChecked`): an access out of
   * bounds then means a check was wrongly removed, and fails with an error that is not a trap */
  readonly strictBounds: boolean;
  readonly globals: readonly MidGlobal[];
  /** the shadow stack's pointer (`__stack_pointer`, the global `ModuleMeta.stackPointer` names), which `frame.enter`,
   * `stack.slot` and `frame.leave` move; null in a module without one (a translated module) */
  readonly stackPointer: MidGlobal | null;
  readonly tables: readonly MidTable[];
  /** the function references `ref.func` makes, by function index */
  readonly funcs: readonly unknown[];
  /** call function `func` with arguments; its results as an array */
  call(func: number, args: unknown[]): unknown[];
  /** call the function at index i of the table, which must have type `sig`; traps otherwise */
  callIndirect(table: number, sig: number, i: number, args: unknown[]): unknown[];
  memoryInit(data: number, d: number, s: number, n: number): void;
  dataDrop(data: number): void;
  tableInit(table: number, elem: number, d: number, s: number, n: number): void;
  elemDrop(elem: number): void;
  tableCopy(dst: number, src: number, d: number, s: number, n: number): void;
}

/** An instantiated tag is an identity even when its signature is shared. */
export class ExceptionTag {
  declare readonly type: import('./module.ts').FuncType;
  constructor(type: import('./module.ts').FuncType) {
    this.type = type;
  }
}

/** The exception object doubles as its rethrowable reference. */
export class WasmException extends Error {
  declare readonly tag: ExceptionTag;
  declare readonly words: unknown[];
  constructor(tag: ExceptionTag, size: number) {
    super('uncaught WebAssembly exception');
    this.name = 'WasmException';
    this.tag = tag;
    this.words = new Array(size);
  }
}

export interface ExceptionState {
  pending: WasmException | null;
}

export interface ExceptionRuntime extends MidRuntime {
  readonly tags: readonly ExceptionTag[];
  readonly exceptions: ExceptionState;
}
