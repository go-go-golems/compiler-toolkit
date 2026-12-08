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
 * Exception handling: the state a `throw` and a `try_table` read and write (the ops `eh.*`, ir.ts). An exception is a
 * tag and a payload of values; it is either *pending* (in flight, on its way to a handler) or owned by the code that
 * took it. A module with no exception-handling instruction never touches it.
 */
export interface MidEh {
  /** start building an exception: its tag is the instance's tag `tag` */
  ehBegin(tag: number): void;
  /** the value of payload slot `slot` of the exception being built */
  ehArg(slot: number, value: unknown): void;
  /** the exception being built is now pending */
  ehGo(): void;
  /** whether an exception is pending */
  ehPending(): number;
  /** take the pending exception (it is no longer pending): its exnref */
  ehTake(): unknown;
  /** make an exception pending again (throw_ref) */
  ehThrowRef(exn: unknown): void;
  /** the tag id of an exception's tag */
  ehTagOf(exn: unknown): number;
  /** the tag id of the instance's tag `tag` (tag identity: an import is the exporter's tag) */
  ehTagId(tag: number): number;
  /** the value of payload slot `slot` of an exception */
  ehGet(exn: unknown, slot: number): unknown;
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
  /** exception handling, for a module that uses it */
  readonly eh?: MidEh;
}
