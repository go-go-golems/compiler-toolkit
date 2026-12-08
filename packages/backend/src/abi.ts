// abi.ts — the runtime ABI between compiled code and the runtime (native/runtime.c), target-independent: the layout
// of a module instance's context, the function object, the table and the trap codes. The reference document
// `ttmp/…/reference/02-the-native-runtime-abi.md` describes it in prose; runtime.c's structs must match it.
//
// One compiled module is one instance: its context is a static data object of the module (the symbol CTX_SYMBOL),
// which the runtime fills when it instantiates the module. Every slot is 8 bytes.

import { funcTypes, globalTypes, importCount, tableTypes } from '@go-go-golems/ctk-mid';
import type { WasmModule } from '@go-go-golems/ctk-mid';

export const ABI_VERSION = 1;

/** the context's header */
export const CTX = {
  /** u8*: the base of linear memory 0 (the x86-64 code keeps it in r15) */
  membase: 0,
  /** u64: memory 0's current size in bytes, kept up to date by the runtime in every instance that shares it */
  memsize: 8,
  /** ctkw_memory*: memory 0 */
  memory: 16,
  /** ctkw_instance*: the runtime's instance */
  instance: 24,
  header: 64,
} as const;

/** a function object (ctkw_func): what an import slot, a table element and a funcref point to */
export const FUNC = {
  /** the entry, with the internal calling convention */
  code: 0,
  /** what r15 (the memory base) must hold when it runs */
  membase: 8,
  /** the canonical id of its type, process-wide */
  typeid: 16,
  /** void (*)(uint64_t *slots): calls it with arguments and results in 8-byte slots (exported functions; else 0) */
  array: 24,
  /** ctkw_instance*, or 0 for a host function */
  instance: 32,
  /** const ctkw_type*: its type */
  type: 40,
  size: 48,
} as const;

/** a table (ctkw_table) */
export const TABLE = {
  /** u64*: the elements (ctkw_func* for funcref, the host's value + 1 for externref; 0 is null) */
  elems: 0,
  /** u32 */
  size: 8,
  max: 12,
} as const;

/** trap codes: compiled code calls ctkw_trap(code); the runtime turns faults into these too */
export const TRAP = {
  unreachable: 1,
  divByZero: 2,
  overflow: 3,
  invalidConversion: 4,
  memoryOutOfBounds: 5,
  undefinedElement: 6,
  uninitializedElement: 7,
  indirectCallTypeMismatch: 8,
  stackExhausted: 9,
  tableOutOfBounds: 10,
  /** throw_ref of a null exnref */
  nullException: 11,
} as const;

/** where everything is in a module's context */
export interface Layout {
  size: number;
  /** slot of imported function i (a ctkw_func*) */
  importFunc(i: number): number;
  /** slot of table i (a ctkw_table*) */
  table(i: number): number;
  /** slot of global i: its value (defined) or a pointer to it (imported, and every v128 global: x64/select.ts) */
  global(i: number): number;
  /** whether global i is imported (its slot holds a pointer) */
  globalImported(i: number): boolean;
  /** slot of type i's canonical id */
  typeid(i: number): number;
  /** the function object of defined function i (index in the function index space) */
  funcObj(i: number): number;
  nImportFuncs: number;
  nImportGlobals: number;
}

/**
 * The identity of a type beyond its shape: the rec group it came from (module.ts `FuncType.rec`), as a 64-bit FNV-1a
 * hash, or 0 for a standalone type. A tag is linked by its type *and* this key, because the spec's type identity tells a
 * rec group's member from a standalone type of the same shape (apps/wasm's tag.wast asserts exactly that).
 */
export function recKey(m: WasmModule, typeIndex: number): bigint {
  const k = m.types[typeIndex]?.rec;
  if (!k) return 0n;
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < k.length; i++) {
    h ^= BigInt(k.charCodeAt(i) & 0xff);
    h = BigInt.asUintN(64, h * 0x100000001b3n);
  }
  return h === 0n ? 1n : h;
}

export function layout(m: WasmModule): Layout {
  const nIF = importCount(m, 'func');
  const nIG = importCount(m, 'global');
  const nFuncs = funcTypes(m).length;
  const nTables = tableTypes(m).length;
  const nGlobals = globalTypes(m).length;
  const funcs = CTX.header;
  const tables = funcs + 8 * nIF;
  const globals = tables + 8 * nTables;
  const types = globals + 8 * nGlobals;
  const objs = types + 8 * m.types.length;
  const size = objs + FUNC.size * (nFuncs - nIF);
  return {
    size,
    importFunc: i => funcs + 8 * i,
    table: i => tables + 8 * i,
    global: i => globals + 8 * i,
    globalImported: i => i < nIG,
    typeid: i => types + 8 * i,
    funcObj: i => objs + FUNC.size * (i - nIF),
    nImportFuncs: nIF,
    nImportGlobals: nIG,
  };
}
