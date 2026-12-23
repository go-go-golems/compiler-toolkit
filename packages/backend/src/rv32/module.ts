// rv32/module.ts — a whole module as a code image: every function allocated and emitted, assembled by packages/rv32
// (RVC, relaxation, relocations by symbol), and the module's description as the image's metadata (ImageMeta, JSON in
// UTF-8), which a runtime instantiates from: types, imports, functions and their symbols, tables, memory, globals,
// exports, segments, the start function and the context layout.

import type { Fn, Module } from '@go-go-golems/compiler-toolkit';
import { X, abiHash, assemble, imageOf, utf8 } from '@go-go-golems/rv32';
import type { Assembled, Func, Line } from '@go-go-golems/rv32';
import { funcTypes, importCount } from '@go-go-golems/ctk-mid';
import type { Features, Instr, Limits, ValType, WasmModule } from '@go-go-golems/ctk-mid';
import { RV32_ABI_VERSION, TRAP, TRAP_SYMBOL, funcSymbol } from './abi.ts';
import { trapEntry } from '../common/tables.ts';
import type { CodeTables } from '../common/tables.ts';
import type { Layout32 } from './abi.ts';
import { allocate } from '../common/regalloc.ts';
import type { Allocation } from '../common/regalloc.ts';
import { splitCriticalEdges } from '../common/edges.ts';
import { coalesceSlots } from '../common/slots.ts';
import { emitFunction } from './emit.ts';
import type { Made } from './emit.ts';
import { rv32Target } from './target.ts';

/** the address images are linked for (relocatable: a loader places them anywhere) */
export const LINK_BASE = 0x42000000;

/** the ABI hash of this backend's images: what a runtime checks before loading one */
export const RV32_ABI_HASH = abiHash(['ctk-wasm-rv32', `abi ${RV32_ABI_VERSION}`, 'ilp32f', 's9 ctx, s10 memlimit, s11 membase']);

/**
 * a constant expression as [op, value]: op is the Wasm opcode, value a decimal string (i64 and f64 bits too; a v128's
 * 128 bits as an unsigned integer, byte 0 the lowest; its op is 0xfd0c, v128.const's prefix and sub-opcode)
 */
export type ConstExpr = [number, string];
const CONST_OP: Record<string, number> = {
  'i32.const': 0x41, 'i64.const': 0x42, 'f32.const': 0x43, 'f64.const': 0x44, 'ref.null': 0xd0, 'ref.func': 0xd2, 'global.get': 0x23,
  'v128.const': 0xfd0c,
};
/** a v128 (16 bytes, byte 0 first) as one unsigned integer, byte 0 the lowest */
const v128Bits = (v: readonly number[]): bigint => v.reduceRight((acc, x) => (acc << 8n) | BigInt(x), 0n);
function constExpr(e: Instr[]): ConstExpr {
  if (e.length !== 1) throw new Error(`constant expressions of ${e.length} instructions are not supported`);
  const i = e[0];
  const op = CONST_OP[i.op];
  if (op === undefined) throw new Error(`not a constant instruction: ${i.op}`);
  if (i.op === 'ref.null') return [op, '0'];
  if (i.op === 'ref.func' || i.op === 'global.get') return [op, String(i.x!)];
  if (i.op === 'v128.const') return [op, v128Bits(i.value as readonly number[]).toString()];
  return [op, String(i.value)];
}

/** what the image's metadata says about the module */
export interface ImageMeta {
  abi: number;
  /** Wasm 2.0's instantiation (segments in order, traps) or 1.0's (everything checked first) */
  v2: boolean;
  ctx: { size: number; importFuncs: number[]; tables: number[]; globals: number[]; typeids: number[]; funcObjs: number[] };
  types: { params: ValType[]; results: ValType[] }[];
  imports: { module: string; name: string; kind: string; type?: number; elem?: string; limits?: Limits; global?: { type: ValType; mutable: boolean } }[];
  /** per function index: its type, and its symbol (defined functions) */
  funcs: { type: number; sym?: string }[];
  tables: { elem: string; limits: Limits }[];
  mem: Limits | null;
  memImported: boolean;
  globals: { type: ValType; mutable: boolean; init: ConstExpr }[];
  exports: { name: string; kind: string; index: number }[];
  elems: { mode: string; table: number; type: string; offset?: ConstExpr; items: ConstExpr[] }[];
  datas: { mode: string; offset?: ConstExpr; bytes: string }[];
  start: number | null;
}

// base64 without host APIs (the compiler core runs under QuickJS too)
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < b.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < b.length ? B64[n & 63] : '=');
  }
  return s;
}
export function fromBase64(s: string): Uint8Array {
  const clean = s.replace(/=+$/, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n = [0, 1, 2, 3].reduce((acc, k) => (acc << 6) | (i + k < clean.length ? B64.indexOf(clean[i + k]) : 0), 0);
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

export function moduleMeta(m: WasmModule, layout: Layout32, features: Features): ImageMeta {
  const nIF = importCount(m, 'func');
  const fts = funcTypes(m);
  const funcIdx: number[] = [];
  for (const im of m.imports) if (im.desc.kind === 'func') funcIdx.push(im.desc.type);
  const nTables = m.imports.filter(i => i.desc.kind === 'table').length + m.tables.length;
  const nGlobals = m.imports.filter(i => i.desc.kind === 'global').length + m.globals.length;
  const memImport = m.imports.find(i => i.desc.kind === 'memory');
  return {
    abi: RV32_ABI_VERSION,
    v2: features.bulkMemory,
    ctx: {
      size: layout.size,
      importFuncs: Array.from({ length: nIF }, (_, i) => layout.importFunc(i)),
      tables: Array.from({ length: nTables }, (_, i) => layout.table(i)),
      globals: Array.from({ length: nGlobals }, (_, i) => layout.global(i)),
      typeids: m.types.map((_, i) => layout.typeid(i)),
      funcObjs: Array.from({ length: fts.length - nIF }, (_, j) => layout.funcObj(nIF + j)),
    },
    types: m.types.map(t => ({ params: t.params, results: t.results })),
    imports: m.imports.map(im => {
      const d = im.desc;
      const base = { module: im.module, name: im.name, kind: d.kind };
      if (d.kind === 'func') return { ...base, type: d.type };
      if (d.kind === 'table') return { ...base, elem: d.table.elem, limits: d.table.limits };
      if (d.kind === 'memory') return { ...base, limits: d.mem.limits };
      if (d.kind === 'tag') throw new Error('RV32 does not support tag imports');
      return { ...base, global: d.global };
    }),
    funcs: [...funcIdx.map(type => ({ type })), ...m.funcs.map((type, j) => ({ type, sym: funcSymbol(nIF + j) }))],
    tables: m.tables.map(t => ({ elem: t.elem, limits: t.limits })),
    mem: memImport && memImport.desc.kind === 'memory' ? memImport.desc.mem.limits : (m.mems[0]?.limits ?? null),
    memImported: !!memImport,
    globals: m.globals.map(g => ({ type: g.type.type, mutable: g.type.mutable, init: constExpr(g.init) })),
    exports: m.exports.map(e => {
      if (e.kind === 'tag') throw new Error('RV32 does not support tag exports');
      return { name: e.name, kind: e.kind, index: e.index };
    }),
    elems: m.elems.map(e => ({
      mode: e.mode,
      table: e.table,
      type: e.type,
      offset: e.offset ? constExpr(e.offset) : undefined,
      items: e.init.map(constExpr),
    })),
    datas: m.datas.map(d => ({ mode: d.mode, offset: d.offset ? constExpr(d.offset) : undefined, bytes: toBase64(d.bytes) })),
    start: m.start,
  };
}

export interface FunctionStats {
  name: string;
  values: number;
  alloc: Allocation;
  /** spill slots after coalescing (alloc.slots before) */
  slots: number;
  frame: number;
}

export interface EmittedModule {
  funcs: Func[];
  assembled: Assembled;
  image: Uint8Array;
  meta: ImageMeta;
  stats: FunctionStats[];
  /** what each line of `funcs` was emitted for, when asked for */
  made?: Map<Line, Made>;
}

/** Allocate, emit and assemble every function of the selected module `mir`; the image carries `meta`. */
export function emitModule(m: WasmModule, mir: Module<any>, layout: Layout32, features: Features, opts: { rvc?: boolean; shareChecks?: boolean; keepOrigins?: boolean; codes?: CodeTables } = {}): EmittedModule {
  const nIF = importCount(m, 'func');
  const byIndex = new Map<number, Fn<any>>(mir.fns.map((g: Fn<any>) => [g.meta.index as number, g]));
  const funcs: Func[] = [];
  const stats: FunctionStats[] = [];
  const made = opts.keepOrigins ? new Map<Line, Made>() : undefined;
  m.funcs.forEach((_, j) => {
    const i = nIF + j;
    const f = byIndex.get(i);
    if (!f) throw new Error(`no machine function for function ${i}`);
    splitCriticalEdges(f);
    const n = f.size;
    const alloc = allocate(f, rv32Target);
    // spill slots whose contents are never live at once share one, as on x86-64 (all RV32 slots are 4 bytes)
    const { slots } = coalesceSlots(f, alloc.slots);
    const out = emitFunction(f, funcSymbol(i), slots, { layout, made, shareChecks: opts.shareChecks });
    funcs.push(out.func);
    stats.push({ name: f.name, values: n, alloc, slots, frame: out.frame });
  });
  // far branches (over jal's ±1 MiB, in functions larger than that: SQLite's sqlite3VdbeExec) go through t5, which
  // the allocator never assigns (target.ts) and which no emitted code keeps live into a label (the assembler checks)
  // the code tables of indirect tail calls (../common/tables.ts), and the code for the elements that cannot be called:
  // a trap, whose message gets no index (t5)
  const codes = opts.codes?.used() ?? [];
  if (codes.length)
    for (const [e, code] of [['undefined', TRAP.undefinedElement], ['null', TRAP.uninitializedElement], ['type', TRAP.indirectCallTypeMismatch]] as const)
      funcs.push({ name: trapEntry(e), code: [{ op: 'li', rd: X.t5, imm: -1 }, { op: 'li', rd: X.t6, imm: code }, { op: 'tail', sym: TRAP_SYMBOL }] });
  const tables = codes.map(t => ({ name: t.symbol, funcs: t.entries.map(e => (typeof e === 'number' ? funcSymbol(e) : trapEntry(e))) }));
  const assembled = assemble(funcs, { base: LINK_BASE, rvc: opts.rvc ?? true, farScratch: X.t5, tables });
  const meta = moduleMeta(m, layout, features);
  const image = imageOf(assembled, { abiHash: RV32_ABI_HASH, meta: utf8(JSON.stringify(meta)) });
  return { funcs, assembled, image, meta, stats, ...(made ? { made } : {}) };
}
