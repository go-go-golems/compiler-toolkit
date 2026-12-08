// runtime.ts — what mid's evals need from a running program: the context of `module.run(fn, args, ctx)`. A load reads
// `ctx.mem0()`, `global.get` reads `ctx.globals[i].value`, a call goes through `ctx.call`, a frame moves
// `ctx.stackPointer`. mid only says what it reads;
// a runtime provides it (apps/wasm's `Instance`, which instantiates and links Wasm modules, implements it). Traps are
// thrown `Trap`s (numeric.ts), from mid's evals and from the runtime alike.

/** linear memory: what loads, stores, memory.size/grow/fill/copy and the bounds checks use */
import type { FuncType } from './module.ts';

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

/** a tag of a running instance: its process-global id (what an exception carries) and its type */
export interface MidTag {
  readonly id: number;
  readonly type: FuncType;
}

/**
 * The exception handling of a runtime (MidRuntime.eh): one pending-exception slot per engine process, the tag index
 * space of one instance, and the exceptions. An exception carries its tag and its payload as raw words (the IR's own
 * values: f32 and f64 are their bits, a v128 its two i64 halves). exnref is the exception object, or null.
 */
export interface EhRuntime {
  /** the instance's tags, by index (imported tags first) */
  readonly tags: readonly MidTag[];
  /** allocate an exception of the module's tag `tag` (payload words unset), make it pending, and return it */
  alloc(tag: number): unknown;
  /** write payload word `index` of e */
  store(e: unknown, index: number, v: unknown): void;
  /** e must not be null: make e pending and return it */
  throwRef(e: unknown): unknown;
  /** whether an exception is pending */
  check(): boolean;
  /** the pending exception, or null */
  current(): unknown;
  /** the process-global id of the instance's tag `tag` */
  tag(tag: number): number;
  /** the id of e's tag */
  tagOf(e: unknown): number;
  /** e's payload as the words of the module's tag `tag`: one value for a one-word payload, else the array of words */
  payload(tag: number, e: unknown): unknown;
  /** the pending exception is handled: clear the slot */
  clear(): void;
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
  /** the exception handling, in a module that uses it (features.exceptions); else undefined */
  readonly eh?: EhRuntime;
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
