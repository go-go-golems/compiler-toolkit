// rv32/abi.ts — the runtime ABI of the RV32 backend: ../abi.ts's objects (context, function object, table, trap codes)
// with 32-bit pointers and slots. The reference document `ttmp/…/CTK-007…/reference/02-the-rv32-runtime-abi.md`
// describes it in prose, with every difference from the x86-64 ABI.
//
// One loaded image is one instance (as one shared object is on x86-64): the image refers to its context through the
// external symbol CTX_SYMBOL, which the loader binds to the context the runtime allocated. Compiled code keeps the
// context's address in s9, linear memory 0's base in s11 and its bounds limit (memsize - 7, or 0) in s10.

import { funcTypes, globalTypes, importCount, tableTypes } from '@go-go-golems/ctk-mid';
import type { WasmModule } from '@go-go-golems/ctk-mid';
export { ABI_VERSION, TRAP } from '../abi.ts';

/** the RV32 ABI's own version, which the image's ABI hash includes (bump on any change to this file's layouts) */
export const RV32_ABI_VERSION = 1;

/** the context's header (every field 4 bytes) */
export const CTX32 = {
  /** u8*: the base of linear memory 0 (what s11 holds) */
  membase: 0,
  /** u32: memory 0's size in bytes (the runtime keeps it below 4 GiB) */
  memsize: 4,
  /** u32: memsize - 7, or 0 when memsize < 8: what s10 holds, the limit of the one-compare bounds check */
  memlimit: 8,
  /** the runtime's memory object (opaque) */
  memory: 12,
  /** the runtime's instance (opaque; 0 until instantiated) */
  instance: 16,
  /** the lowest stack pointer a function's frame may reach; below it, "call stack exhausted" */
  stackLimit: 20,
  header: 32,
} as const;

/** a function object: what an import slot, a table element and a funcref point to */
export const FUNC32 = {
  /** the entry, with the internal calling convention */
  code: 0,
  /** the context its code runs with (s9; s10 and s11 come from that context), or a context without memory for a host function */
  ctx: 4,
  /** the canonical id of its type */
  typeid: 8,
  /** an entry for hosts, or 0 (the emulator runtime calls `code` directly) */
  array: 12,
  /** the runtime's instance, 0 for a host function */
  instance: 16,
  /** the runtime's type descriptor (opaque) */
  type: 20,
  size: 24,
} as const;

/** a table */
export const TABLE32 = {
  /** u32*: the elements (a function object's address for funcref, the host's value + 1 for externref; 0 is null) */
  elems: 0,
  /** u32 */
  size: 4,
  /** u32, 0xffffffff when absent */
  max: 8,
  /** bytes of the object (the runtime keeps nothing else in it) */
  bytes: 16,
} as const;

/** the symbols an image refers to and the loader binds */
export const CTX_SYMBOL = '__ctkw_ctx';
export const TRAP_SYMBOL = '__ctkw_trap';
/** runtime functions, called with ilp32f's convention, the context's address first */
export const RT = {
  memoryGrow: '__ctkw_memory_grow',
  memoryFill: '__ctkw_memory_fill',
  memoryCopy: '__ctkw_memory_copy',
  memoryInit: '__ctkw_memory_init',
  dataDrop: '__ctkw_data_drop',
  tableGet: '__ctkw_table_get',
  tableSet: '__ctkw_table_set',
  tableSize: '__ctkw_table_size',
  tableGrow: '__ctkw_table_grow',
  tableFill: '__ctkw_table_fill',
  tableCopy: '__ctkw_table_copy',
  tableInit: '__ctkw_table_init',
  elemDrop: '__ctkw_elem_drop',
} as const;

/** the symbol of defined function i (index in the function index space) */
export const funcSymbol = (i: number): string => `f${i}`;

/** where everything is in a module's context */
export interface Layout32 {
  size: number;
  /** slot of imported function i (a function object's address) */
  importFunc(i: number): number;
  /** slot of table i (a table's address) */
  table(i: number): number;
  /** slot of global i: its value (defined; 8 bytes for i64 and f64, low word first; 16 for v128, word 0 first) or its
   * address (imported) */
  global(i: number): number;
  globalImported(i: number): boolean;
  /** slot of type i's canonical id */
  typeid(i: number): number;
  /** the function object of defined function i (index in the function index space) */
  funcObj(i: number): number;
  nImportFuncs: number;
  nImportGlobals: number;
}

/** the context layout: the header, then imports, tables, globals and type ids (small offsets first), function objects last */
export function layout32(m: WasmModule): Layout32 {
  const nIF = importCount(m, 'func');
  const nIG = importCount(m, 'global');
  const nFuncs = funcTypes(m).length;
  const nTables = tableTypes(m).length;
  const gts = globalTypes(m);
  const funcs = CTX32.header;
  const tables = funcs + 4 * nIF;
  let at = tables + 4 * nTables;
  const globals: number[] = gts.map((g, i) => {
    const o = at;
    at += i < nIG ? 4 : g.type === 'i64' || g.type === 'f64' ? 8 : g.type === 'v128' ? 16 : 4;
    return o;
  });
  const types = at;
  const objs = types + 4 * m.types.length;
  const size = objs + FUNC32.size * (nFuncs - nIF);
  return {
    size,
    importFunc: i => funcs + 4 * i,
    table: i => tables + 4 * i,
    global: i => globals[i],
    globalImported: i => i < nIG,
    typeid: i => types + 4 * i,
    funcObj: i => objs + FUNC32.size * (i - nIF),
    nImportFuncs: nIF,
    nImportGlobals: nIG,
  };
}
