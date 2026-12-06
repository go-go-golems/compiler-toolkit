// codegen.ts — the typed AST to wasm trees (wir.ts), plus everything a module needs around them: which functions and
// globals are reachable, function indices, types, imports and exports, the function table, the static data area,
// the stack. Each C function becomes one tree, built with a toolkit builder after `b.loc(…)` for the C position of
// each expression, so every wasm instruction traces back to its C source.
//
// Storage: scalar locals whose address is never taken are wasm locals; everything else lives in the function's frame
// in linear memory, below `__stack_pointer`, at fixed offsets from a local `$fp`. Control flow: structured statements
// map to block/loop/br; functions with goto (or a switch with nested case labels) are lowered to basic blocks laid out
// in a dispatch loop, where forward jumps are direct branches and backward jumps go through a br_table (design doc).

import { fail } from './diag.ts';
import type { Pos } from './diag.ts';
import { constValue } from './sema.ts';
import type { ConstVal } from './sema.ts';
import { T, alignOf, intOf, isFloat, isInteger, sizeOf, wasmType } from './types.ts';
import type { CType, Field } from './types.ts';
import type { InitItem, StrLit, Sym, TExpr, TFunc, TStmt, TUnit } from './tast.ts';
import { single } from './link.ts';
import type { Program } from './link.ts';
import { W } from './wir.ts';
import type { Node } from './wir.ts';
import type { FuncType, ValType } from '@go-go-golems/ctk-wasm';

export const DATA_BASE = 1024;

// setjmp and longjmp (CTK-011 P2; design: the ticket's reference document "setjmp and longjmp in ctk-c"). WebAssembly
// 1.0/2.0 cannot leave several frames at once, so a longjmp unwinds by returning: `__builtin_longjmp(env, v)` (the
// library's longjmp) stores the target in globals and sets $jtok, the target activation's token, which is never 0; every
// call to a function that may unwind is followed by `global.get $jtok; br_if $pad` (emit.ts, the call's `unwind`
// attribute), and the function's pad returns (giving its frame back), or, in the function whose activation the token
// names, lands: the setjmp's value is set, the stack pointer is restored and the basic-block dispatch jumps to the
// block where the setjmp's statement continues. Which functions may unwind is decided over the whole program
// (ModuleGen.unwindAnalysis), so a program that never calls longjmp compiles as if none of this existed.
/** the globals of setjmp/longjmp, after __stack_pointer (0) and __heap_base (1), in a module that uses them */
export const G_JTOK = 2; // the token of the activation a longjmp unwinds to; 0 when no longjmp is unwinding
export const G_JSITE = 3; // the landing site: the block's entry in the target's dispatch
export const G_JVAL = 4; // the value setjmp returns there (never 0)
export const G_JSP = 5; // the stack pointer when the target's setjmp was called
export const G_JCTR = 6; // the last token given to an activation of a function with setjmp
export const SJLJ_GLOBALS = 5;
/** a jmp_buf's words (libc/include/setjmp.h): the activation's token, the site, the stack pointer */
const JB_TOKEN = 0,
  JB_SITE = 4,
  JB_SP = 8;

/**
 * the alignment of a variadic argument's slot: its type's, at least 4 and at most 16 (the buffer's own alignment in the
 * caller's frame, so caller and callee agree on the slot of an over-aligned struct, which va_arg copies from there)
 */
const vaAlign = (t: CType): number => Math.min(Math.max(alignOf(t), 4), 16);

/** whether evaluating e may change memory or call something (conservative) */
function mayHaveEffects(e: TExpr): boolean {
  if (['call', 'assign', 'opassign', 'incdec', 'va_arg', 'va_start', 'va_copy', 'stmtexpr', 'builtin', 'compound'].includes(e.k)) return true;
  for (const v of Object.values(e)) if (v !== e.type && v && typeof v === 'object' && 'k' in v && 'type' in v && 'pos' in v && mayHaveEffects(v as TExpr)) return true;
  return false;
}
export const STACK_SIZE = 65536;

export interface CodegenOptions {
  /** compile every function with the basic-block (goto) scheme */
  gotoAll?: boolean;
  stackSize?: number;
  /** source lines by file, for the text of provenance positions */
  sources?: Map<string, string[]>;
  /** export `main` (freestanding modules; a WASI command exports `_start` instead) */
  exportMain?: boolean;
  /** an undefined function becomes an import from `env` (as wasm-ld --allow-undefined); else it is an error */
  allowUndefined?: boolean;
  /** CTK-014 prototype: a copy of a constant size up to this many bytes (struct and union assignment, struct
   * arguments and results, memcpy/memmove with a constant size) is loads into locals then stores, instead of
   * `memory.copy` (which apps/wasm's backends lower to a runtime call); 0 (the default) keeps memory.copy */
  inlineCopy?: number;
}

export interface FuncOut {
  name: string;
  sym: Sym;
  index: number;
  type: number;
  params: ValType[];
  results: ValType[];
  /** the declared locals after the parameters */
  locals: ValType[];
  root: Node;
  /** the scheme the body was compiled with */
  cfg: boolean;
  /** the local holding the caller's stack pointer, when the function has a frame */
  frameLocal: number | null;
}

export interface ImportOut {
  module: string;
  name: string;
  type: number;
  sym: Sym;
}

export interface ModuleOut {
  types: FuncType[];
  imports: ImportOut[];
  funcs: FuncOut[];
  /** function indices in table slots 1… (slot 0 is null) */
  table: number[];
  /** some function calls through a pointer: the module needs a table even when nothing is in it */
  indirect: boolean;
  /** active data segments */
  data: { offset: number; bytes: Uint8Array }[];
  stackTop: number;
  dataEnd: number;
  pages: number;
  exports: { name: string; func: number }[];
  /** C names of the function index space */
  names: string[];
  /** symbol addresses, for listings */
  addresses: Map<Sym, number>;
  /** the module uses setjmp or longjmp: it has their globals (G_JTOK…) */
  sjlj: boolean;
}

type WT = 'i32' | 'i64' | 'f32' | 'f64';
/** the wasm type holding a value of C type t (aggregates and functions are handled by address: i32) */
const wt = (t: CType): WT => wasmType(t) ?? 'i32';

/** generate a whole program (link.ts), or one unit on its own */
export function codegen(prog: Program | TUnit, opts: CodegenOptions = {}): ModuleOut {
  return new ModuleGen('canon' in prog ? prog : single(prog), opts).run();
}

/** a Map from symbols that looks every key up by its canonical symbol (link.ts) */
class SymMap<V> extends Map<Sym, V> {
  declare c: (s: Sym) => Sym;
  constructor(c: (s: Sym) => Sym) {
    super();
    this.c = c;
  }
  get(k: Sym): V | undefined {
    return super.get(this.c(k));
  }
  set(k: Sym, v: V): this {
    return super.set(this.c(k), v);
  }
  has(k: Sym): boolean {
    return super.has(this.c(k));
  }
}
class SymSet extends Set<Sym> {
  declare c: (s: Sym) => Sym;
  constructor(c: (s: Sym) => Sym) {
    super();
    this.c = c;
  }
  add(k: Sym): this {
    return super.add(this.c(k));
  }
  has(k: Sym): boolean {
    return super.has(this.c(k));
  }
}

/** symbols the linker defines: addresses at the end of the static data (as wasm-ld's) */
const LINKER_SYMS = new Set(['__heap_base', '__data_end']);

// ------------------------------------------------------------------ walking the typed AST
const SKIP = new Set(['type', 'pos', 'sym', 'lit', 'field', 'label', 'ft', 'cases']);
/** visit every expression node under x (statements, expressions, initializer items) */
function walk(x: unknown, f: (e: TExpr) => boolean | void): void {
  if (!x || typeof x !== 'object') return;
  if (Array.isArray(x)) {
    for (const y of x) walk(y, f);
    return;
  }
  const o = x as Record<string, unknown>;
  if (typeof o.k === 'string' && 'type' in o && 'pos' in o && f(o as unknown as TExpr) === false) return;
  for (const k of Object.keys(o)) if (!SKIP.has(k)) walk(o[k], f);
}

class ModuleGen {
  declare unit: Program;
  declare canon: (s: Sym) => Sym;
  declare opts: CodegenOptions;
  declare types: FuncType[];
  declare typeKeys: Map<string, number>;
  declare funcIndex: SymMap<number>;
  declare tableSlot: SymMap<number>;
  declare table: number[];
  declare indirect: boolean;
  declare addr: SymMap<number>;
  declare strAddr: Map<StrLit, number>;
  declare reachedFuncs: SymSet;
  declare reachedVars: SymSet;
  declare reachedStrs: Set<StrLit>;
  declare tabled: SymSet;
  /** functions that may return while a longjmp unwinds (unwindAnalysis) */
  declare unwinds: SymSet;
  /** the wasm types (typeKey) of the address-taken functions that may unwind: a call_indirect of one may unwind */
  declare unwindTypes: Set<string>;
  /** functions with a setjmp */
  declare sjFuncs: SymSet;
  /** exported functions that nothing in the program calls (the host's entry points, `_start`) */
  declare entries: SymSet;
  /** the library's __ctk_longjmp_lost (an unwinding that reaches an entry point), when the program has longjmp */
  declare lostSym: Sym | null;
  declare sjlj: boolean;
  constructor(prog: Program, opts: CodegenOptions) {
    this.unit = prog;
    const c = (this.canon = prog.canon);
    this.opts = opts;
    this.types = [];
    this.typeKeys = new Map();
    this.funcIndex = new SymMap(c);
    this.tableSlot = new SymMap(c);
    this.table = [];
    this.indirect = false;
    this.addr = new SymMap(c);
    this.strAddr = new Map();
    this.reachedFuncs = new SymSet(c);
    this.reachedVars = new SymSet(c);
    this.reachedStrs = new Set();
    this.tabled = new SymSet(c);
    this.unwinds = new SymSet(c);
    this.unwindTypes = new Set();
    this.sjFuncs = new SymSet(c);
    this.entries = new SymSet(c);
    this.lostSym = null;
    this.sjlj = false;
  }

  /** the exported name of a function, or null */
  exportName(s0: Sym): string | null {
    const s = this.canon(s0);
    if (s.attrs.exportName) return s.attrs.exportName;
    if (s.attrs.visibility === 'default' && s.linkage === 'external') return s.name;
    if (s.name === 'main' && s.linkage === 'external' && this.opts.exportMain !== false) return 'main';
    return null;
  }

  reach(): void {
    const defs = new SymMap<TFunc>(this.canon);
    for (const f of this.unit.funcs) defs.set(f.sym, f);
    const work: Sym[] = [];
    const reachSym = (s: Sym) => {
      if (s.kind === 'func') {
        if (!this.reachedFuncs.has(s)) {
          this.reachedFuncs.add(s);
          work.push(s);
        }
      } else if (s.kind === 'var' && s.storage === 'global' && !this.reachedVars.has(s)) {
        this.reachedVars.add(s);
        work.push(s);
      }
    };
    // a function named other than as the callee of a direct call needs a table slot
    const visitNode = (e: TExpr): boolean => {
      if (e.k === 'str') this.reachedStrs.add(e.lit);
      if (e.k === 'var') {
        reachSym(e.sym);
        if (e.sym.kind === 'func') this.tabled.add(e.sym);
      }
      if (e.k === 'call' && e.sym && e.f.k === 'decay' && e.f.e.k === 'var') {
        reachSym(e.sym);
        walk(e.args, visitNode);
        return false;
      }
      // a longjmp whose target is not active anywhere unwinds up to an entry point, which reports it with the library's
      // __ctk_longjmp_lost (libc/src/setjmp.c)
      if (e.k === 'builtin' && e.name === 'longjmp' && !this.lostSym) {
        const lost = this.unit.funcSyms.find(s => s.name === '__ctk_longjmp_lost' && s.linkage === 'external' && s.defined);
        if (lost) reachSym((this.lostSym = this.canon(lost)));
      }
      return true;
    };
    for (const f of this.unit.funcs) if (this.exportName(f.sym)) reachSym(f.sym);
    while (work.length) {
      const s = work.pop()!;
      if (s.kind === 'func') {
        const d = defs.get(s);
        if (d) walk(d.body, visitNode);
      } else {
        const init = this.canon(s).init;
        if (init) walk(init, visitNode);
      }
    }
  }

  /** a call's callee is a function called directly (else the call is a call_indirect); as call() decides */
  isDirect(e: TExpr & { k: 'call' }): boolean {
    return !!e.sym && e.f.k === 'decay' && e.f.e.k === 'var' && this.funcIndex.has(e.sym);
  }
  /** the wasm signature a call_indirect of this call checks, as a key (as call() computes it) */
  indirectKey(e: TExpr & { k: 'call' }): string {
    const s = this.sig(e.ft.proto ? e.ft : { ...e.ft, params: e.args.map(a => a.type), proto: true });
    return `${s.params.join(',')}>${s.results.join(',')}`;
  }

  /**
   * the may-unwind analysis, over the whole program (the C library included: qsort's comparator may longjmp): a
   * function may unwind when it has a longjmp (`__builtin_longjmp`, which the library's longjmp is), calls one that
   * may, or makes a call_indirect whose signature is that of an address-taken function that may (a call_indirect of
   * another signature traps before it gets there). After each such call the caller tests the unwinding flag. Also
   * which functions have a setjmp, and the entry points: exported, and neither called nor address-taken here.
   */
  unwindAnalysis(order: TFunc[]): void {
    const info = new Map<Sym, { direct: Sym[]; indirect: string[]; longjmp: boolean }>();
    const called = new SymSet(this.canon);
    for (const f of order) {
      const it = { direct: [] as Sym[], indirect: [] as string[], longjmp: false };
      walk(f.body, e => {
        if (e.k === 'builtin' && e.name === 'longjmp') it.longjmp = true;
        if (e.k === 'builtin' && e.name === 'setjmp') this.sjFuncs.add(f.sym);
        if (e.k === 'call') {
          if (this.isDirect(e)) {
            it.direct.push(this.canon(e.sym!));
            called.add(e.sym!);
          } else it.indirect.push(this.indirectKey(e));
        }
      });
      info.set(this.canon(f.sym), it);
    }
    for (const [s, it] of info) if (it.longjmp) this.unwinds.add(s);
    for (let changed = this.unwinds.size > 0; changed; ) {
      changed = false;
      for (const s of this.unwinds)
        if (this.tabled.has(s)) {
          const t = this.sig(s.type as CType & { k: 'func' });
          this.unwindTypes.add(`${t.params.join(',')}>${t.results.join(',')}`);
        }
      for (const [s, it] of info)
        if (!this.unwinds.has(s) && (it.direct.some(d => this.unwinds.has(d)) || it.indirect.some(k => this.unwindTypes.has(k)))) {
          this.unwinds.add(s);
          changed = true;
        }
    }
    for (const f of order) if (this.exportName(f.sym) && !called.has(f.sym) && !this.tabled.has(f.sym)) this.entries.add(f.sym);
    this.sjlj = this.unwinds.size > 0 || this.sjFuncs.size > 0;
  }

  typeIndex(params: ValType[], results: ValType[]): number {
    const key = `${params.join(',')}>${results.join(',')}`;
    let i = this.typeKeys.get(key);
    if (i === undefined) {
      i = this.types.length;
      this.types.push({ params, results });
      this.typeKeys.set(key, i);
    }
    return i;
  }

  sig(ft: CType & { k: 'func' }): { params: ValType[]; results: ValType[] } {
    const params: ValType[] = [];
    if (ft.ret.k === 'struct') params.push('i32');
    for (const p of ft.params) params.push(wt(p));
    if (ft.variadic) params.push('i32');
    const results: ValType[] = ft.ret.k === 'void' || ft.ret.k === 'struct' ? [] : [wt(ft.ret)];
    return { params, results };
  }

  run(): ModuleOut {
    this.reach();
    const defs = new SymMap<TFunc>(this.canon);
    for (const f of this.unit.funcs) defs.set(f.sym, f);
    // imports: reachable functions without a definition
    const imports: ImportOut[] = [];
    const names: string[] = [];
    for (const s of this.unit.funcSyms) {
      if (!this.reachedFuncs.has(s) || defs.has(s)) continue;
      if (this.opts.allowUndefined === false && !s.attrs.importModule) fail(s.pos, `undefined reference to '${s.name}'`);
      const { params, results } = this.sig(s.type as CType & { k: 'func' });
      this.funcIndex.set(s, imports.length);
      imports.push({ module: s.attrs.importModule ?? 'env', name: s.attrs.importName ?? s.name, type: this.typeIndex(params, results), sym: s });
      names.push(s.name);
    }
    const order = this.unit.funcs.filter(f => this.reachedFuncs.has(f.sym));
    order.forEach((f, i) => {
      this.funcIndex.set(f.sym, imports.length + i);
      names.push(f.sym.name);
    });
    // the table: functions whose address is used, in order of index
    for (const s of [...this.tabled].sort((a, b) => this.funcIndex.get(a)! - this.funcIndex.get(b)!)) {
      if (!this.funcIndex.has(s)) continue;
      this.tableSlot.set(s, this.table.length + 1);
      this.table.push(this.funcIndex.get(s)!);
    }
    // static data, smallest objects first (equal sizes keep the order strings, initialized globals, zero-initialized
    // ones): addresses below 2048 fit a 12-bit immediate, so on RV32 a scalar there is one `lw` from the memory's base,
    // where after a large array (binary_trees' `arena_top` after its 8 MB `arena`) it is a `lui`, an `add` and the
    // `lw`. C gives distinct objects no order.
    let at = DATA_BASE;
    const place = (size: number, align: number) => {
      at = Math.ceil(at / align) * align;
      const a = at;
      at += size;
      return a;
    };
    const vars = this.unit.globals.filter(g => this.reachedVars.has(g));
    const hasData = (g: Sym) => !!g.init && g.init.some(it => !isZeroInit(it));
    const items: { size: number; align: number; set: (a: number) => void }[] = [];
    for (const s of this.unit.strings) if (this.reachedStrs.has(s)) items.push({ size: s.units.length * s.size, align: s.size, set: a => this.strAddr.set(s, a) });
    for (const pass of [true, false])
      for (const g of vars) {
        if (hasData(g) !== pass) continue;
        if (!g.defined && LINKER_SYMS.has(g.name)) continue;
        if (!g.defined) fail(g.pos, `undefined reference to '${g.name}'`);
        // the object's size, or more when its initializer fills a flexible array member
        let size = sizeOf(g.type, g.pos);
        for (const it of g.init ?? []) size = Math.max(size, it.offset + (it.e.k === 'str' && it.type.k === 'array' && it.type.n === null ? it.e.lit.units.length * it.e.lit.size : sizeOf(it.type)));
        items.push({ size, align: Math.max(alignOf(g.type), g.align, 1), set: a => this.addr.set(g, a) });
      }
    for (const it of items.sort((x, y) => x.size - y.size)) it.set(place(it.size, it.align));
    const dataEnd = at;
    const stackTop = Math.ceil(dataEnd / 16) * 16 + (this.opts.stackSize ?? STACK_SIZE);
    for (const g of vars) if (!g.defined) this.addr.set(g, g.name === '__heap_base' ? stackTop : dataEnd);
    const bytes = new Uint8Array(dataEnd - DATA_BASE);
    for (const [s, a] of this.strAddr) writeUnits(bytes, a - DATA_BASE, s.units, s.size, s.units.length);
    for (const g of vars) if (g.init) for (const it of g.init) this.writeInit(bytes, this.addr.get(g)! - DATA_BASE, it);
    this.unwindAnalysis(order);
    const funcs: FuncOut[] = [];
    for (const f of order) {
      // a function with setjmp uses the basic-block scheme: its setjmp sites are blocks that the dispatch can enter
      const g = new FuncGen(this, f, !!this.opts.gotoAll || f.needsCfg || this.sjFuncs.has(f.sym));
      funcs.push(g.run());
    }
    const exports: { name: string; func: number }[] = [];
    for (const f of order) {
      const n = this.exportName(f.sym);
      if (n) exports.push({ name: n, func: this.funcIndex.get(f.sym)! });
    }
    return {
      types: this.types, imports, funcs, table: this.table, indirect: this.indirect, data: segments(bytes, DATA_BASE), stackTop, dataEnd,
      pages: Math.max(1, Math.ceil(stackTop / 65536)), exports, names, addresses: this.addr, sjlj: this.sjlj,
    };
  }

  /** the value of an address constant */
  addrOf(c: ConstVal & { k: 'addr' }, pos: Pos): number {
    if (c.str) return this.strAddr.get(c.str)! + c.offset;
    const s = c.sym!;
    if (s.kind === 'func') {
      const slot = this.tableSlot.get(s);
      if (slot === undefined) return fail(pos, `internal: no table slot for '${s.name}'`);
      return slot + c.offset;
    }
    const a = this.addr.get(s);
    if (a === undefined) return fail(pos, `internal: no address for '${s.name}'`);
    return a + c.offset;
  }

  writeInit(bytes: Uint8Array, base: number, it: InitItem): void {
    const off = base + it.offset;
    if (it.e.k === 'str' && it.type.k === 'array') {
      const n = it.type.n ?? it.e.lit.units.length;
      writeUnits(bytes, off, it.e.lit.units, it.e.lit.size, n);
      return;
    }
    const c = constValue(it.e);
    if (!c) return fail(it.e.pos, 'initializer element is not a compile-time constant');
    const t = it.type;
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (isFloat(t)) {
      const v = c.k === 'float' ? c.v : c.k === 'int' ? Number(c.v) : 0;
      if (t.size === 4) dv.setFloat32(off, v, true);
      else dv.setFloat64(off, v, true);
      return;
    }
    let v: bigint;
    if (c.k === 'addr') v = BigInt(this.addrOf(c, it.e.pos));
    else if (c.k === 'float') v = BigInt(Math.trunc(c.v));
    else v = c.v;
    const size = it.bits?.size ?? sizeOf(t);
    if (it.bits) {
      const { width, shift } = it.bits;
      const mask = (1n << BigInt(width)) - 1n;
      let unit = 0n;
      for (let i = 0; i < size; i++) unit |= BigInt(bytes[off + i]) << BigInt(8 * i);
      unit = (unit & ~(mask << BigInt(shift))) | ((v & mask) << BigInt(shift));
      for (let i = 0; i < size; i++) bytes[off + i] = Number((unit >> BigInt(8 * i)) & 0xffn);
      return;
    }
    const u = BigInt.asUintN(size * 8, v);
    for (let i = 0; i < size; i++) bytes[off + i] = Number((u >> BigInt(8 * i)) & 0xffn);
  }
}

function isZeroInit(it: InitItem): boolean {
  if (it.e.k === 'str') return it.e.lit.units.every(u => u === 0);
  const c = constValue(it.e);
  return !!c && ((c.k === 'int' && c.v === 0n) || (c.k === 'float' && c.v === 0 && 1 / c.v > 0));
}

function writeUnits(bytes: Uint8Array, off: number, units: number[], size: number, n: number): void {
  for (let i = 0; i < Math.min(n, units.length); i++) {
    const u = units[i];
    for (let k = 0; k < size; k++) bytes[off + i * size + k] = (u >>> (8 * k)) & 0xff;
  }
}

/** the non-zero runs of the data area, as segments (runs separated by fewer than 16 zero bytes are merged) */
function segments(bytes: Uint8Array, base: number): { offset: number; bytes: Uint8Array }[] {
  const out: { offset: number; bytes: Uint8Array }[] = [];
  let i = 0;
  while (i < bytes.length) {
    while (i < bytes.length && bytes[i] === 0) i++;
    if (i >= bytes.length) break;
    const start = i;
    let end = i;
    let zeros = 0;
    for (; i < bytes.length; i++) {
      if (bytes[i] !== 0) {
        end = i + 1;
        zeros = 0;
      } else if (++zeros >= 16) break;
    }
    out.push({ offset: base + start, bytes: bytes.slice(start, end) });
  }
  return out;
}

// ------------------------------------------------------------------ functions
/** an lvalue: a wasm local, memory at an address plus an offset, or a bitfield in memory */
type LV =
  | { k: 'local'; idx: number; type: CType }
  | { k: 'mem'; base: Node | null; stable: (() => Node) | null; offset: number; type: CType; bits: Field['bits'] };

type SymCg = { k: 'local'; idx: number } | { k: 'frame'; off: number } | { k: 'ptrparam'; idx: number };

interface BB {
  id: number;
  stmts: Node[];
  term: Term | null;
  placed: boolean;
}
type Term =
  | { k: 'jump'; to: BB }
  | { k: 'cond'; c: Node; t: BB; f: BB }
  | { k: 'switch'; v: () => Node; wide: boolean; cases: { lo: bigint; hi: bigint; to: BB }[]; dflt: BB }
  | { k: 'ret'; node: Node };

const log2 = (n: number) => (n >= 8 ? 3 : n >= 4 ? 2 : n >= 2 ? 1 : 0);
/** reads and pure ops only: no call, store or local/global write, so evaluating it later gives the same value */
const readsOnly = (v: Node): boolean =>
  (v.pure || v.kind === 'local.get' || v.kind === 'global.get' || /\.load/.test(v.kind)) && v.args.every(readsOnly);

class FuncGen {
  declare m: ModuleGen;
  declare f: TFunc;
  declare cfg: boolean;
  declare b: any;
  declare params: ValType[];
  declare results: ValType[];
  declare locals: ValType[];
  declare frameSize: number;
  declare fpLocal: number;
  declare returns: Node[];
  declare labels: number;
  declare jumps: { brk: number; cont: number | null; contUsed: boolean; brkUsed: boolean }[];
  declare sretIdx: number;
  declare vaIdx: number;
  declare locStack: Pos[];
  // the basic-block scheme
  declare cur: BB | null;
  declare order: BB[];
  declare bbs: number;
  declare bbJumps: { brk: BB; cont: BB | null }[];
  declare labelBB: Map<string, BB>;
  declare caseBB: Map<number, BB>;
  // setjmp and longjmp
  /** the label of the unwinding pad, where calls that may unwind branch to when they return unwinding; -1: none yet */
  declare padLabel: number;
  /** the function has a setjmp: its pad is in the dispatch loop (cfgBody), and lands there */
  declare sj: boolean;
  /** the activation's token (setjmp), the setjmp's value at its landing site */
  declare tokLocal: number;
  declare sjvLocal: number;
  /** the setjmp of the statement being lowered: its value is sjvLocal */
  declare sjSite: TExpr | null;
  /** each setjmp site: the block where its statement continues, and the constant (in its jmp_buf store) that names it */
  declare sjSites: { bb: BB; site: Node }[];

  constructor(m: ModuleGen, f: TFunc, cfg: boolean) {
    this.m = m;
    this.f = f;
    this.cfg = cfg;
    this.b = W.builder();
    const ft = f.sym.type as CType & { k: 'func' };
    const sig = m.sig(ft);
    this.params = sig.params;
    this.results = sig.results;
    this.locals = [];
    this.frameSize = 0;
    this.fpLocal = -1;
    this.returns = [];
    this.labels = 0;
    this.jumps = [];
    this.sretIdx = ft.ret.k === 'struct' ? 0 : -1;
    this.vaIdx = ft.variadic ? this.params.length - 1 : -1;
    this.locStack = [];
    this.cur = null;
    this.order = [];
    this.bbs = 0;
    this.bbJumps = [];
    this.labelBB = new Map();
    this.caseBB = new Map();
    this.padLabel = -1;
    this.sj = m.sjFuncs.has(f.sym);
    this.tokLocal = -1;
    this.sjvLocal = -1;
    this.sjSite = null;
    this.sjSites = [];
  }

  // ------------------------------------------------------------------ helpers
  loc(p: Pos): void {
    const lines = this.m.opts.sources?.get(p.file);
    this.b.loc(`${p.file}:${p.line}:${p.col}`, lines ? (lines[p.line - 1] ?? '').trim() : '');
  }
  /** run `g` with the position `p` current; the position of the enclosing node is current again afterwards */
  at<R>(p: Pos, g: () => R): R {
    this.locStack.push(p);
    this.loc(p);
    try {
      return g();
    } finally {
      this.locStack.pop();
      const q = this.locStack[this.locStack.length - 1];
      if (q) this.loc(q);
    }
  }
  newLocal(t: ValType): number {
    this.locals.push(t);
    return this.params.length + this.locals.length - 1;
  }
  label(): number {
    return this.labels++;
  }
  i32(v: number): Node {
    return this.b['i32.const'](v | 0);
  }
  /** the zero of a wasm value type */
  zero(t: ValType): Node {
    return t === 'i32' ? this.i32(0) : t === 'i64' ? this.b['i64.const'](0n) : this.floatConst(0, t);
  }
  get(idx: number): Node {
    return this.b['local.get']({ local: idx });
  }
  set(idx: number, v: Node): Node {
    return this.b['local.set'](v, { local: idx });
  }
  tee(idx: number, v: Node): Node {
    return this.b['local.tee'](v, { local: idx });
  }
  seq(...xs: (Node | null | undefined)[]): Node {
    const ys = xs.filter((x): x is Node => !!x);
    return ys.length === 1 && ys[0] && !['br', 'return'].includes(ys[0].kind) ? ys[0] : this.b.seq(...ys);
  }
  op(name: string, ...args: Node[]): Node {
    return this.b[name](...args);
  }
  fp(): Node {
    if (this.fpLocal < 0) this.fpLocal = this.newLocal('i32');
    return this.get(this.fpLocal);
  }
  frameAlloc(size: number, align: number): number {
    if (this.fpLocal < 0) this.fpLocal = this.newLocal('i32');
    const off = Math.ceil(this.frameSize / Math.max(align, 1)) * Math.max(align, 1);
    this.frameSize = off + size;
    return off;
  }
  /** the address of a frame slot, as an i32 node */
  frameAddr(off: number): Node {
    return off ? this.op('i32.add', this.fp(), this.i32(off)) : this.fp();
  }

  // ------------------------------------------------------------------ the function
  run(): FuncOut {
    const f = this.f;
    const b = this.b;
    // parameters: wasm locals, or copied into the frame when their address is taken; struct parameters are pointers
    const prologue: Node[] = [];
    let pi = this.sretIdx >= 0 ? 1 : 0;
    this.loc(f.sym.pos);
    for (const p of f.params) {
      const idx = pi++;
      if (p.type.k === 'struct') p.cg = { k: 'ptrparam', idx } as SymCg;
      else if (p.addrTaken) {
        const off = this.frameAlloc(sizeOf(p.type), alignOf(p.type));
        p.cg = { k: 'frame', off } as SymCg;
        prologue.push(this.storeNode(p.type, this.frameAddr(off), 0, this.get(idx)));
      } else p.cg = { k: 'local', idx } as SymCg;
    }
    for (const s of f.locals) {
      if (s.addrTaken) s.cg = { k: 'frame', off: this.frameAlloc(sizeOf(s.type, s.pos), Math.max(alignOf(s.type), s.align, 1)) } as SymCg;
      else s.cg = { k: 'local', idx: this.newLocal(wt(s.type)) } as SymCg;
    }
    if (this.sj) {
      // the activation's token, a number no other activation has had (so a jmp_buf of a returned activation never
      // matches a live one): ++$jctr
      this.tokLocal = this.newLocal('i32');
      this.sjvLocal = this.newLocal('i32');
      prologue.push(
        this.set(this.tokLocal, this.op('i32.add', b['global.get']({ global: G_JCTR }), this.i32(1))),
        b['global.set'](this.get(this.tokLocal), { global: G_JCTR }),
      );
    }
    const body = this.cfg ? this.cfgBody(f.body) : this.stmt(f.body);
    const tail: Node[] = [];
    this.loc(f.body.pos);
    // what falling off the end does (nothing to add when the body already ends in a return)
    const endsInReturn = (n: Node): boolean => n.kind === 'return' || (n.kind === 'seq' && n.args.length > 0 && endsInReturn(n.args[n.args.length - 1]));
    // (C11 6.9.1p12: reaching the closing brace is undefined only when the caller uses the value, so it returns 0)
    if (this.results.length && !endsInReturn(body)) tail.push(this.ret(this.zero(this.results[0])));
    let root: Node;
    let frameLocal: number | null = null;
    if (this.padLabel >= 0 && !this.sj) {
      // calls that may unwind branch out of the body to the pad after it, which returns (a function with setjmp has its
      // pad in the dispatch loop, cfgBody). Nothing else leaves the body but by returning.
      const inner = [body, ...tail];
      if (!this.results.length && !endsInReturn(body)) inner.push(this.ret(null));
      const padded = [b.blk(...inner, { label: this.padLabel, type: '' }), this.unwindAction()];
      if (this.frameSize > 0) {
        const size = Math.ceil(this.frameSize / 16) * 16;
        const old = this.newLocal('i32');
        frameLocal = old;
        const pro = [
          this.set(old, b['global.get']({ global: 0 })),
          b['global.set'](this.tee(this.fpLocal, this.op('i32.sub', this.get(old), this.i32(size))), { global: 0 }),
        ];
        root = b.seq(...pro, ...prologue, ...padded);
      } else root = b.seq(...prologue, ...padded);
    } else if (this.frameSize > 0) {
      // the prologue takes a frame from the stack; every `return` gives it back (emit.ts), and so does the end
      const size = Math.ceil(this.frameSize / 16) * 16;
      const old = this.newLocal('i32');
      frameLocal = old;
      const pro = [
        this.set(old, b['global.get']({ global: 0 })),
        b['global.set'](this.tee(this.fpLocal, this.op('i32.sub', this.get(old), this.i32(size))), { global: 0 }),
      ];
      const restore = this.results.length ? [] : [b['global.set'](this.get(old), { global: 0 })];
      root = b.seq(...pro, ...prologue, body, ...restore, ...tail);
    } else root = b.seq(...prologue, body, ...tail);
    const ft = this.m.sig(f.sym.type as CType & { k: 'func' });
    return {
      name: f.sym.name, sym: f.sym, index: this.m.funcIndex.get(f.sym)!, type: this.m.typeIndex(ft.params, ft.results),
      params: this.params, results: this.results, locals: this.locals, root, cfg: this.cfg, frameLocal,
    };
  }

  ret(v: Node | null): Node {
    const r = v ? this.b.return(v) : this.b.return();
    this.returns.push(r);
    return r;
  }

  // ------------------------------------------------------------------ setjmp and longjmp
  /** the unwinding pad's label (the pad itself is made at the end: run, or cfgBody for a function with setjmp) */
  pad(): number {
    if (this.padLabel < 0) this.padLabel = this.label();
    return this.padLabel;
  }

  /**
   * what the pad does when the unwinding is not for this activation: return (any value: the caller does not use it, it
   * tests the flag and leaves too), giving the frame back. An entry point has no caller to return to: the longjmp's
   * target is not active (its function has returned, or the jmp_buf was never set), which the library reports.
   */
  unwindAction(): Node {
    const b = this.b;
    if (!this.m.entries.has(this.f.sym)) return this.ret(this.results.length ? this.zero(this.results[0]) : null);
    const lost = this.m.lostSym ? this.m.funcIndex.get(this.m.lostSym) : undefined;
    return b.seq(b['global.set'](this.i32(0), { global: G_JTOK }), ...(lost !== undefined ? [b.call({ func: lost })] : []), b.unreachable());
  }

  /**
   * a statement-level expression (or initializer list) about to be lowered: if it has a setjmp, the setjmp's work
   * (store the activation's token, the site and the stack pointer in the jmp_buf; the value 0) ends the current block,
   * and the rest of the statement starts a new one, the landing site, where it reads the setjmp's value from a local
   */
  sjSplit(x: unknown): void {
    if (!this.sj || !x) return;
    const site = findSetjmp(x);
    if (!site) return;
    const b = this.b;
    this.at(site.pos, () => {
      const env = this.newLocal('i32');
      const k = this.i32(0); // the landing block's index, known after the layout (cfgBody)
      const bb = this.newBB();
      this.sjSites.push({ bb, site: k });
      this.emit(
        b.seq(
          this.set(env, this.gen(site.args[0])),
          b['i32.store'](this.get(env), this.get(this.tokLocal), { offset: JB_TOKEN, align: 2 }),
          b['i32.store'](this.get(env), k, { offset: JB_SITE, align: 2 }),
          b['i32.store'](this.get(env), b['global.get']({ global: 0 }), { offset: JB_SP, align: 2 }),
          this.set(this.sjvLocal, this.i32(0)),
        ),
      );
      this.startBB(bb);
    });
    this.sjSite = site;
  }

  /** __builtin_longjmp(env, v): the target and the value into the globals, then unwind (to this function's pad) */
  longjmp(e: TExpr & { k: 'builtin' }): Node {
    const b = this.b;
    const env = this.newLocal('i32'),
      v = this.newLocal('i32'),
      t = this.newLocal('i32');
    const word = (off: number) => b['i32.load'](this.get(env), { offset: off, align: 2 });
    return b.seq(
      this.set(env, this.gen(e.args[0])),
      this.set(v, this.gen(e.args[1])),
      b['global.set'](word(JB_SITE), { global: G_JSITE }),
      b['global.set'](word(JB_SP), { global: G_JSP }),
      // longjmp(env, 0) makes setjmp return 1 (C11 7.13.2.1p4)
      b['global.set'](b.select(this.get(v), this.i32(1), this.get(v)), { global: G_JVAL }),
      // a jmp_buf no setjmp has filled (token 0) gets a token no activation has: the unwinding reaches the entry point
      this.set(t, word(JB_TOKEN)),
      b['global.set'](b.select(this.get(t), this.i32(-1), this.get(t)), { global: G_JTOK }),
      b.br({ label: this.pad() }),
    );
  }

  // ------------------------------------------------------------------ lvalues
  lvalue(e: TExpr): LV {
    return this.at(e.pos, () => this.lvalue_(e));
  }
  lvalue_(e: TExpr): LV {
    switch (e.k) {
      case 'var': {
        const s = e.sym;
        if (s.storage === 'global' || s.kind === 'func') {
          const a = this.m.addr.get(s);
          if (a === undefined) return fail(e.pos, `internal: no address for '${s.name}'`);
          return { k: 'mem', base: null, stable: () => this.i32(0), offset: a, type: e.type, bits: null };
        }
        const cg = s.cg as SymCg;
        if (!cg) return fail(e.pos, `internal: no storage for '${s.name}'`);
        if (cg.k === 'local') return { k: 'local', idx: cg.idx, type: e.type };
        if (cg.k === 'ptrparam') return { k: 'mem', base: null, stable: () => this.get(cg.idx), offset: 0, type: e.type, bits: null };
        return { k: 'mem', base: null, stable: () => this.fp(), offset: cg.off, type: e.type, bits: null };
      }
      case 'str':
        return { k: 'mem', base: null, stable: () => this.i32(0), offset: this.m.strAddr.get(e.lit)!, type: e.type, bits: null };
      case 'deref': {
        const { base, offset } = this.address(e.e);
        return { k: 'mem', base, stable: null, offset, type: e.type, bits: null };
      }
      case 'member': {
        const lv = this.lvalue(e.e);
        if (lv.k !== 'mem') return fail(e.pos, 'internal: member of a non-memory lvalue');
        return { ...lv, offset: lv.offset + e.offset, type: e.type, bits: e.field.bits };
      }
      case 'compound': {
        const s = e.sym;
        if (!s.cg) s.cg = { k: 'frame', off: this.frameAlloc(sizeOf(s.type), alignOf(s.type)) } as SymCg;
        const off = (s.cg as { off: number }).off;
        const init = this.initObject(s.type, () => this.fp(), off, e.init);
        return { k: 'mem', base: this.seq(init, this.fp()), stable: null, offset: off, type: e.type, bits: null };
      }
      default:
        return fail(e.pos, `internal: not an lvalue (${e.k})`);
    }
  }

  /** an address as a base node plus a non-negative constant offset (pointer + constant folds into the offset) */
  address(p: TExpr): { base: Node; offset: number } {
    if (p.k === 'ptradd' && !p.neg && p.i.k === 'int') {
      const d = Number(p.i.value) * p.size;
      if (d >= 0 && d < 0x80000000) {
        const r = this.address(p.p);
        return { base: r.base, offset: r.offset + d };
      }
    }
    if (p.k === 'decay' || p.k === 'addr') {
      const lv = this.lvalue(p.e);
      if (lv.k === 'mem' && !lv.bits) return { base: lv.base ?? lv.stable!(), offset: lv.offset };
    }
    return { base: this.gen(p), offset: 0 };
  }

  /** an lvalue whose address can be used more than once: a setup node (or null) and the stable lvalue */
  stabilize(lv: LV): { setup: Node | null; lv: LV } {
    if (lv.k === 'local' || lv.stable) return { setup: null, lv };
    const t = this.newLocal('i32');
    return { setup: this.set(t, lv.base!), lv: { ...lv, base: null, stable: () => this.get(t) } };
  }

  baseOf(lv: LV & { k: 'mem' }): Node {
    return lv.base ?? lv.stable!();
  }

  load(lv: LV): Node {
    if (lv.k === 'local') return this.get(lv.idx);
    const t = lv.type;
    if (t.k === 'struct' || t.k === 'array' || t.k === 'func') return this.addrNode(lv);
    if (lv.bits) return this.loadBits(lv);
    return this.loadNode(t, this.baseOf(lv), lv.offset);
  }

  addrNode(lv: LV & { k: 'mem' }): Node {
    const base = this.baseOf(lv);
    if (!lv.offset) return base;
    if (base.kind === 'i32.const') {
      const v = (base.attrs as { value: number }).value + lv.offset;
      return this.i32(v);
    }
    return this.op('i32.add', base, this.i32(lv.offset));
  }

  loadNode(t: CType, base: Node, offset: number): Node {
    const it = t.k === 'enum' ? t.e.base : t;
    let op: string;
    if (it.k === 'int') {
      if (it.size === 1) op = it.signed ? 'i32.load8_s' : 'i32.load8_u';
      else if (it.size === 2) op = it.signed ? 'i32.load16_s' : 'i32.load16_u';
      else if (it.size === 4) op = 'i32.load';
      else op = 'i64.load';
    } else if (it.k === 'float') op = it.size === 4 ? 'f32.load' : 'f64.load';
    else op = 'i32.load';
    return this.b[op](base, { offset, align: log2(sizeOf(it)) });
  }

  storeNode(t: CType, base: Node, offset: number, v: Node): Node {
    const it = t.k === 'enum' ? t.e.base : t;
    let op: string;
    if (it.k === 'int') op = it.size === 1 ? 'i32.store8' : it.size === 2 ? 'i32.store16' : it.size === 4 ? 'i32.store' : 'i64.store';
    else if (it.k === 'float') op = it.size === 4 ? 'f32.store' : 'f64.store';
    else op = 'i32.store';
    return this.b[op](base, v, { offset, align: log2(sizeOf(it)) });
  }

  /** the storage unit of a bitfield of type t: its load op and width in bits; `bytes` when it is not the type's size */
  unit(t: CType, bytes?: number): { ld: string; st: string; w: 32 | 64; size: number } {
    const size = bytes ?? sizeOf(t);
    if (size === 8) return { ld: 'i64.load', st: 'i64.store', w: 64, size };
    return { ld: size === 1 ? 'i32.load8_u' : size === 2 ? 'i32.load16_u' : 'i32.load', st: size === 1 ? 'i32.store8' : size === 2 ? 'i32.store16' : 'i32.store', w: 32, size };
  }

  loadBits(lv: LV & { k: 'mem' }): Node {
    const { width, shift, size } = lv.bits!;
    const u = this.unit(lv.type, size);
    const signed = intOf(lv.type).signed;
    const raw = this.b[u.ld](this.baseOf(lv), { offset: lv.offset, align: log2(u.size) });
    if (u.w === 64) {
      const k = (n: number) => this.b['i64.const'](BigInt(n));
      const x = signed
        ? this.op('i64.shr_s', this.op('i64.shl', raw, k(64 - shift - width)), k(64 - width))
        : this.op('i64.and', this.op('i64.shr_u', raw, k(shift)), this.b['i64.const'](BigInt.asIntN(64, (1n << BigInt(width)) - 1n)));
      return sizeOf(lv.type) === 8 ? x : this.op('i32.wrap_i64', x); // a packed field of a narrower type in a wider unit
    }
    if (signed) return this.op('i32.shr_s', this.op('i32.shl', raw, this.i32(32 - shift - width)), this.i32(32 - width));
    const sh = shift ? this.op('i32.shr_u', raw, this.i32(shift)) : raw;
    return width === 32 ? sh : this.op('i32.and', sh, this.i32(width === 32 ? -1 : (1 << width) - 1));
  }

  /**
   * store v into a bitfield (read-modify-write); lv must be stable. The storage unit is read after v is evaluated: v
   * may change another field of the same unit (`s.a = f()` where f sets s.b), and C sequences the store after the
   * right operand, so a unit read before v would write the other field's old value back. A v that only reads (no
   * calls, stores or local writes) is used in place; any other v is evaluated into a temporary first.
   */
  storeBits(lv: LV & { k: 'mem' }, v: Node): Node {
    if (!readsOnly(v)) {
      const t = this.newLocal(sizeOf(lv.type) === 8 ? 'i64' : 'i32');
      return this.seq(this.set(t, v), this.storeBits(lv, this.get(t)));
    }
    const { width, shift, size } = lv.bits!;
    const u = this.unit(lv.type, size);
    const old = this.b[u.ld](this.baseOf(lv), { offset: lv.offset, align: log2(u.size) });
    let nv: Node;
    if (u.w === 64) {
      if (sizeOf(lv.type) !== 8) v = this.op('i64.extend_i32_u', v); // a packed field of a narrower type in a wider unit
      const mask = (1n << BigInt(width)) - 1n;
      const k = (n: bigint) => this.b['i64.const'](BigInt.asIntN(64, n));
      nv = this.op('i64.or', this.op('i64.and', old, k(~(mask << BigInt(shift)))), this.op('i64.shl', this.op('i64.and', v, k(mask)), k(BigInt(shift))));
    } else {
      const mask = width === 32 ? -1 : (1 << width) - 1;
      const field = this.op('i32.and', v, this.i32(mask));
      nv = this.op('i32.or', this.op('i32.and', old, this.i32(~(mask << shift))), shift ? this.op('i32.shl', field, this.i32(shift)) : field);
    }
    return this.b[u.st](this.baseOf(lv), nv, { offset: lv.offset, align: log2(u.size) });
  }

  /** the value a bitfield holds after storing v into it (truncated and, if signed, sign-extended) */
  bitsValue(lv: LV & { k: 'mem' }, v: Node): Node {
    const { width } = lv.bits!;
    const signed = intOf(lv.type).signed;
    if (sizeOf(lv.type) === 8) {
      const k = (n: number) => this.b['i64.const'](BigInt(n));
      return signed ? this.op('i64.shr_s', this.op('i64.shl', v, k(64 - width)), k(64 - width)) : this.op('i64.and', v, this.b['i64.const'](BigInt.asIntN(64, (1n << BigInt(width)) - 1n)));
    }
    if (width === 32) return v;
    return signed ? this.op('i32.shr_s', this.op('i32.shl', v, this.i32(32 - width)), this.i32(32 - width)) : this.op('i32.and', v, this.i32((1 << width) - 1));
  }

  /** store v (a value of lv's type) into lv; lv must be stable if it is a bitfield */
  store(lv: LV, v: Node): Node {
    if (lv.k === 'local') return this.set(lv.idx, v);
    if (lv.bits) return this.storeBits(lv, v);
    if (lv.type.k === 'struct' || lv.type.k === 'array') return this.copy(this.addrNode(lv), v, sizeOf(lv.type), alignOf(lv.type));
    return this.storeNode(lv.type, this.baseOf(lv), lv.offset, v);
  }

  copy(dst: Node, src: Node, size: number, align = 1): Node {
    if (size > 0 && size <= (this.m.opts.inlineCopy ?? 0)) return this.inlineCopy(dst, src, size, align);
    return this.b['memory.copy'](dst, src, this.i32(size));
  }

  /** CTK-014 prototype (CodegenOptions.inlineCopy): a constant-size copy as loads of 8, 4, 2 and 1 bytes into locals,
   * all before the stores, so an overlap reads what memmove reads; the alignment hints are the type's */
  inlineCopy(dst: Node, src: Node, size: number, align: number): Node {
    const d = this.newLocal('i32'),
      s = this.newLocal('i32');
    const out: Node[] = [this.set(d, dst), this.set(s, src)];
    const parts: { off: number; n: number; t: number }[] = [];
    for (let off = 0; off < size; ) {
      const n = size - off >= 8 ? 8 : size - off >= 4 ? 4 : size - off >= 2 ? 2 : 1;
      const t = this.newLocal(n === 8 ? 'i64' : 'i32');
      const ld = n === 8 ? 'i64.load' : n === 4 ? 'i32.load' : n === 2 ? 'i32.load16_u' : 'i32.load8_u';
      out.push(this.set(t, this.b[ld](this.get(s), { offset: off, align: log2(Math.min(n, align)) })));
      parts.push({ off, n, t });
      off += n;
    }
    for (const p of parts) {
      const st = p.n === 8 ? 'i64.store' : p.n === 4 ? 'i32.store' : p.n === 2 ? 'i32.store16' : 'i32.store8';
      out.push(this.b[st](this.get(d), this.get(p.t), { offset: p.off, align: log2(Math.min(p.n, align)) }));
    }
    return this.b.seq(...out);
  }

  // ------------------------------------------------------------------ conversions
  convert(n: Node, from: CType, to: CType): Node {
    if (to.k === 'void') return this.b.drop(n);
    const f = from.k === 'enum' ? from.e.base : from.k === 'ptr' ? T.ulong : from;
    const t = to.k === 'enum' ? to.e.base : to.k === 'ptr' ? T.ulong : to;
    if (f.k === 'struct' || t.k === 'struct' || f.k === 'array' || f.k === 'func') return n;
    if (t.k === 'int' && t.kind === 'bool') {
      if (f.k === 'int' && f.kind === 'bool') return n;
      return this.toBool(n, f);
    }
    if (f.k === 'int' && t.k === 'int') {
      let x = n;
      if (f.size === 8 && t.size === 8) return n;
      if (f.size === 8) x = this.op('i32.wrap_i64', x);
      else if (t.size === 8) return this.op(f.signed ? 'i64.extend_i32_s' : 'i64.extend_i32_u', n);
      if (t.size >= 4) return x;
      // narrowing to 8 or 16 bits: a no-op when the value already fits the target's normalization
      if (f.size < 8 && ((f.signed === t.signed && f.size <= t.size) || (!f.signed && f.size < t.size))) return x;
      if (t.signed) return this.op(t.size === 1 ? 'i32.extend8_s' : 'i32.extend16_s', x);
      return this.op('i32.and', x, this.i32(t.size === 1 ? 0xff : 0xffff));
    }
    if (f.k === 'int' && t.k === 'float') {
      const src = f.size === 8 ? 'i64' : 'i32';
      return this.op(`${t.size === 4 ? 'f32' : 'f64'}.convert_${src}_${f.signed ? 's' : 'u'}`, n);
    }
    if (f.k === 'float' && t.k === 'int') {
      const dst = t.size === 8 ? 'i64' : 'i32';
      // the saturating truncation: C leaves out-of-range values undefined; this never traps
      const signed = t.signed || t.size < 4;
      const x = this.op(`${dst}.trunc_sat_${f.size === 4 ? 'f32' : 'f64'}_${signed ? 's' : 'u'}`, n);
      return t.size < 4 ? this.convert(x, T.int, t) : x;
    }
    if (f.k === 'float' && t.k === 'float') {
      if (f.size === t.size) return n;
      return this.op(t.size === 4 ? 'f32.demote_f64' : 'f64.promote_f32', n);
    }
    return n;
  }

  toBool(n: Node, f: CType): Node {
    const w = wt(f);
    if (w === 'i32') return this.op('i32.ne', n, this.i32(0));
    if (w === 'i64') return this.op('i64.ne', n, this.b['i64.const'](0n));
    if (w === 'f32') return this.op('f32.ne', n, this.b['f32.const'](0));
    return this.op('f64.ne', n, this.b['f64.const'](0n));
  }

  /** a condition: an i32 that is nonzero for true */
  cond(e: TExpr): Node {
    return this.at(e.pos, () => {
      if (e.k === 'not') return this.op('i32.eqz', this.cond(e.e));
      const n = this.gen(e);
      if (wt(e.type) === 'i32') return n;
      return this.toBool(n, e.type);
    });
  }

  /** a value that is 0 or 1 */
  bool01(e: TExpr): Node {
    if (e.k === 'bin' && ['==', '!=', '<', '>', '<=', '>='].includes(e.op)) return this.gen(e);
    if (e.k === 'not' || e.k === 'logic') return this.gen(e);
    return this.toBool(this.gen(e), e.type);
  }

  // ------------------------------------------------------------------ expressions
  gen(e: TExpr): Node {
    return this.at(e.pos, () => this.gen_(e));
  }

  gen_(e: TExpr): Node {
    const b = this.b;
    switch (e.k) {
      case 'int': {
        const w = wt(e.type);
        if (w === 'i64') return b['i64.const'](BigInt.asIntN(64, e.value));
        if (w === 'f32' || w === 'f64') return this.floatConst(Number(e.value), w);
        return this.i32(Number(BigInt.asIntN(32, e.value)));
      }
      case 'float':
        return this.floatConst(e.value, wt(e.type));
      case 'str':
      case 'var':
      case 'deref':
      case 'member':
      case 'compound':
        return this.load(this.lvalue(e));
      case 'rval':
        return this.load(this.lvalue(e.e));
      case 'decay': {
        if (e.e.k === 'var' && e.e.sym.kind === 'func') {
          const slot = this.m.tableSlot.get(e.e.sym);
          if (slot === undefined) return fail(e.pos, `internal: no table slot for '${e.e.sym.name}'`);
          return this.i32(slot);
        }
        const lv = this.lvalue(e.e);
        if (lv.k !== 'mem') return fail(e.pos, 'internal: decay of a non-memory object');
        return this.addrNode(lv);
      }
      case 'addr': {
        const lv = this.lvalue(e.e);
        if (lv.k !== 'mem') return fail(e.pos, 'internal: address of a register variable');
        return this.addrNode(lv);
      }
      case 'cast': {
        if (e.type.k === 'void') return this.genVoid(e.e);
        return this.convert(this.gen(e.e), e.e.type, e.type);
      }
      case 'bin':
        return this.binop(e.op, e.l, e.r, e.l.type);
      case 'ptradd': {
        const p = this.gen(e.p);
        const idx = e.i.k === 'int' ? null : this.gen(e.i);
        if (idx === null) {
          const d = Number(BigInt.asIntN(32, (e.i as TExpr & { k: 'int' }).value)) * e.size;
          if (d === 0) return p;
          return this.op(e.neg ? 'i32.sub' : 'i32.add', p, this.i32(d));
        }
        const scaled = e.size === 1 ? idx : this.op('i32.mul', idx, this.i32(e.size));
        return this.op(e.neg ? 'i32.sub' : 'i32.add', p, scaled);
      }
      case 'ptrdiff': {
        const d = this.op('i32.sub', this.gen(e.l), this.gen(e.r));
        return e.size === 1 ? d : this.op('i32.div_s', d, this.i32(e.size));
      }
      case 'logic': {
        const c = this.cond(e.l);
        const r = this.bool01(e.r);
        return e.op === '&&'
          ? b.if(c, b.seq(r), b.seq(this.i32(0)), { label: this.label(), type: 'i32' })
          : b.if(c, b.seq(this.i32(1)), b.seq(r), { label: this.label(), type: 'i32' });
      }
      case 'not': {
        const w = wt(e.e.type);
        const x = this.gen(e.e);
        if (w === 'i32') return this.op('i32.eqz', x);
        if (w === 'i64') return this.op('i64.eqz', x);
        return this.op(w === 'f32' ? 'f32.eq' : 'f64.eq', x, w === 'f32' ? b['f32.const'](0) : b['f64.const'](0n));
      }
      case 'unop': {
        const w = wt(e.type);
        const x = this.gen(e.e);
        if (e.op === '-') {
          if (w === 'f32' || w === 'f64') return this.op(`${w}.neg`, x);
          return this.op(`${w}.sub`, w === 'i64' ? b['i64.const'](0n) : this.i32(0), x);
        }
        return this.op(`${w}.xor`, x, w === 'i64' ? b['i64.const'](-1n) : this.i32(-1));
      }
      case 'cond': {
        const c = this.cond(e.c);
        if (e.type.k === 'void') return b.if(c, b.seq(this.genVoid(e.a)), b.seq(this.genVoid(e.b)), { label: this.label(), type: '' });
        return b.if(c, b.seq(this.gen(e.a)), b.seq(this.gen(e.b)), { label: this.label(), type: wt(e.type) });
      }
      case 'comma':
        return this.seq(this.genVoid(e.l), this.gen(e.r));
      case 'assign':
        return this.assign(e, true);
      case 'opassign':
        return this.opassign(e, true);
      case 'incdec':
        return this.incdec(e, true);
      case 'call':
        return this.call(e);
      case 'va_start':
        return this.vaStart(e.ap);
      case 'va_arg':
        return this.vaArg(e.ap, e.of);
      case 'va_copy': {
        const lv = this.lvalue(e.d);
        return this.store(lv, this.gen(e.s));
      }
      case 'builtin':
        return this.builtin(e);
      case 'stmtexpr':
        return this.seq(...e.body.map(s => this.stmt(s)), e.last ? this.gen(e.last) : null);
    }
  }

  floatConst(v: number, w: string): Node {
    if (w === 'f32') {
      const buf = new DataView(new ArrayBuffer(4));
      buf.setFloat32(0, v, true);
      return this.b['f32.const'](buf.getUint32(0, true));
    }
    const buf = new DataView(new ArrayBuffer(8));
    buf.setFloat64(0, v, true);
    return this.b['f64.const'](buf.getBigUint64(0, true));
  }

  binop(op: string, le: TExpr, re: TExpr, t: CType): Node {
    const w = wt(t);
    const l = this.gen(le);
    let r = this.gen(re);
    const fl = w === 'f32' || w === 'f64';
    const signed = t.k === 'ptr' ? false : fl ? true : intOf(t).signed;
    const su = signed ? '_s' : '_u';
    if (op === '<<' || op === '>>') {
      // the count has its own promoted type; wasm wants the shifted operand's
      const rw = wt(re.type);
      if (rw !== w) r = w === 'i64' ? this.op('i64.extend_i32_u', r) : this.op('i32.wrap_i64', r);
      return this.op(op === '<<' ? `${w}.shl` : `${w}.shr${su}`, l, r);
    }
    const map: Record<string, string> = fl
      ? { '+': 'add', '-': 'sub', '*': 'mul', '/': 'div', '==': 'eq', '!=': 'ne', '<': 'lt', '>': 'gt', '<=': 'le', '>=': 'ge' }
      : {
          '+': 'add', '-': 'sub', '*': 'mul', '/': `div${su}`, '%': `rem${su}`, '&': 'and', '|': 'or', '^': 'xor', '==': 'eq',
          '!=': 'ne', '<': `lt${su}`, '>': `gt${su}`, '<=': `le${su}`, '>=': `ge${su}`,
        };
    const name = map[op];
    if (!name) return fail(le.pos, `internal: no wasm op for '${op}' on ${w}`);
    return this.op(`${w}.${name}`, l, r);
  }

  assign(e: TExpr & { k: 'assign' }, want: boolean): Node {
    const lv0 = this.lvalue(e.l);
    if (e.l.type.k === 'struct') {
      const size = sizeOf(e.l.type);
      if (lv0.k !== 'mem') return fail(e.pos, 'internal: struct in a register');
      if (!want) return this.copy(this.addrNode(lv0), this.gen(e.r), size, alignOf(e.l.type));
      const { setup, lv } = this.stabilize(lv0);
      return this.seq(setup, this.copy(this.addrNode(lv as LV & { k: 'mem' }), this.gen(e.r), size, alignOf(e.l.type)), this.addrNode(lv as LV & { k: 'mem' }));
    }
    const v = this.gen(e.r);
    if (lv0.k === 'local') return want ? this.tee(lv0.idx, v) : this.set(lv0.idx, v);
    if (lv0.bits) {
      const { setup, lv } = this.stabilize(lv0);
      const m = lv as LV & { k: 'mem' };
      if (!want) return this.seq(setup, this.storeBits(m, v));
      const t = this.newLocal(wt(e.type));
      return this.seq(setup, this.set(t, v), this.storeBits(m, this.get(t)), this.bitsValue(m, this.get(t)));
    }
    if (!want) return this.store(lv0, v);
    const t = this.newLocal(wt(e.type));
    return this.seq(this.store(lv0, this.tee(t, v)), this.get(t));
  }

  /** l op= r, and ++/--: read, compute in `ct`, convert back, write; the value is the new (or, for post, old) value */
  rmw(lv0: LV, compute: (old: Node) => Node, want: boolean, post: boolean, pos: Pos): Node {
    void pos;
    const { setup, lv } = this.stabilize(lv0);
    const lt = lv.type;
    if (!want) return this.seq(setup, this.store(lv, compute(this.load(lv))));
    const t = this.newLocal(wt(lt));
    if (post) {
      const v = this.tee(t, this.load(lv));
      return this.seq(setup, this.store(lv, compute(v)), this.get(t));
    }
    if (lv.k === 'mem' && lv.bits) return this.seq(setup, this.set(t, compute(this.load(lv))), this.storeBits(lv, this.get(t)), this.bitsValue(lv, this.get(t)));
    return this.seq(setup, this.store(lv, this.tee(t, compute(this.load(lv)))), this.get(t));
  }

  opassign(e: TExpr & { k: 'opassign' }, want: boolean): Node {
    const lv = this.lvalue(e.l);
    const lt = e.l.type;
    // a right operand with effects is evaluated before the left operand is read, as GCC and clang order it (C leaves
    // the order unspecified; gcc torture pr58943: `x[0] |= f()` where f changes x[0])
    let r = this.gen(e.r);
    let first: Node | null = null;
    if (mayHaveEffects(e.r)) {
      const t = this.newLocal(wt(e.r.type));
      first = this.set(t, r);
      r = this.get(t);
    }
    const then = (n: Node) => (first ? this.seq(first, n) : n);
    if (lt.k === 'ptr') {
      const scaled = e.size === 1 ? r : this.op('i32.mul', r, this.i32(e.size));
      return then(this.rmw(lv, old => this.op(e.op === '+' ? 'i32.add' : 'i32.sub', old, scaled), want, false, e.pos));
    }
    return then(
      this.rmw(
        lv,
        old => {
          const a = this.convert(old, lt, e.ct);
          const res = this.binopNodes(e.op, a, r, e.ct, e.r.type);
          return this.convert(res, e.ct, lt);
        },
        want,
        false,
        e.pos,
      ),
    );
  }

  /** a binary op on already generated operands */
  binopNodes(op: string, l: Node, r: Node, t: CType, rt: CType): Node {
    const w = wt(t);
    const fl = w === 'f32' || w === 'f64';
    const signed = fl ? true : intOf(t).signed;
    const su = signed ? '_s' : '_u';
    if (op === '<<' || op === '>>') {
      const rw = wt(rt);
      let rr = r;
      if (rw !== w) rr = w === 'i64' ? this.op('i64.extend_i32_u', r) : this.op('i32.wrap_i64', r);
      return this.op(op === '<<' ? `${w}.shl` : `${w}.shr${su}`, l, rr);
    }
    const map: Record<string, string> = fl
      ? { '+': 'add', '-': 'sub', '*': 'mul', '/': 'div' }
      : { '+': 'add', '-': 'sub', '*': 'mul', '/': `div${su}`, '%': `rem${su}`, '&': 'and', '|': 'or', '^': 'xor' };
    return this.op(`${w}.${map[op]}`, l, r);
  }

  incdec(e: TExpr & { k: 'incdec' }, want: boolean): Node {
    const lv = this.lvalue(e.l);
    const t = e.l.type;
    const w = wt(t);
    return this.rmw(
      lv,
      old => {
        if (t.k === 'int' && t.kind === 'bool') {
          // ++b is 1; --b flips (b - 1 converted back to _Bool)
          return e.delta > 0 ? this.i32(1) : this.op('i32.ne', this.op('i32.sub', old, this.i32(1)), this.i32(0));
        }
        if (w === 'f32' || w === 'f64') return this.op(`${w}.add`, old, this.floatConst(e.delta, w));
        if (w === 'i64') return this.op('i64.add', old, this.b['i64.const'](BigInt(e.delta)));
        const pt = promoteInt(t);
        const v = this.op('i32.add', old, this.i32(e.delta));
        return t.k === 'ptr' ? v : this.convert(v, pt, t);
      },
      want,
      e.post,
      e.pos,
    );
  }

  call(e: TExpr & { k: 'call' }): Node {
    const b = this.b;
    // the callee's own type when it is known (a call through an unprototyped declaration)
    const ft = (e.sym ? (this.m.canon(e.sym).type as CType & { k: 'func' }) : e.ft);
    const args: Node[] = [];
    let sret: number | null = null;
    if (ft.ret.k === 'struct') {
      sret = this.frameAlloc(sizeOf(ft.ret), alignOf(ft.ret));
      args.push(this.frameAddr(sret));
    }
    const fixed = ft.proto ? ft.params.length : e.ft.proto ? e.ft.params.length : e.args.length;
    const extra: Node[] = [];
    e.args.forEach((a, i) => {
      if (i < fixed) {
        const pt = ft.proto ? ft.params[i] : a.type;
        let n = this.gen(a);
        if (a.type.k === 'struct') {
          const size = sizeOf(a.type);
          const off = this.frameAlloc(size, alignOf(a.type));
          n = this.seq(this.copy(this.frameAddr(off), n, size, alignOf(a.type)), this.frameAddr(off));
        } else if (ft.proto && wt(pt) !== wt(a.type)) n = this.convert(n, a.type, pt);
        args.push(n);
      } else if (ft.variadic || !ft.proto) extra.push(this.gen(a));
      else extra.push(this.genVoid(a));
    });
    // a definition in another unit that takes more parameters than this call passes (`main(argc, argv, envp)`
    // called by _start): the missing ones are zero
    if (ft.proto && e.args.length < ft.params.length)
      for (const pt of ft.params.slice(e.args.length)) args.push(this.zero(wt(pt)));
    // … or fewer: the extra arguments are evaluated for their effects
    const dropped = ft.proto && !ft.variadic ? extra : [];
    if (ft.variadic) {
      const va = e.args.slice(fixed);
      if (!va.length) args.push(this.i32(0));
      else {
        // the variadic arguments, each at the next offset aligned to its alignment, in a buffer in the frame
        const offs: number[] = [];
        let size = 0;
        for (const a of va) {
          const al = vaAlign(a.type);
          size = Math.ceil(size / al) * al;
          offs.push(size);
          size += a.type.k === 'struct' ? sizeOf(a.type) : Math.max(sizeOf(a.type), 4);
        }
        const buf = this.frameAlloc(size, 16);
        const stores = va.map((a, k) =>
          a.type.k === 'struct'
            ? this.copy(this.frameAddr(buf + offs[k]), extra[k], sizeOf(a.type), alignOf(a.type))
            : this.storeNode(a.type, this.fp(), buf + offs[k], extra[k]),
        );
        args.push(this.seq(...stores, this.frameAddr(buf)));
      }
    } else if (extra.length && !ft.proto) {
      // more arguments than the definition takes: evaluated, then dropped
      for (const x of extra) args.push(x);
    }
    const sig = this.m.sig(ft);
    let callNode: Node;
    if (e.sym && e.f.k === 'decay' && e.f.e.k === 'var' && this.m.funcIndex.has(e.sym)) {
      if (!ft.proto && args.length !== sig.params.length) {
        // an unprototyped call whose argument count differs from the definition's
        while (args.length > sig.params.length) args.pop();
      }
      callNode = b.call(...args, { func: this.m.funcIndex.get(e.sym)!, ...(this.m.unwinds.has(e.sym) ? { unwind: this.pad() } : {}) });
      if (dropped.length) callNode = this.seq(...dropped, callNode)!;
      // a definition in another unit whose result differs from this unit's declaration (`void main()`)
      // (the call site's declared result, not e.type: a struct result used as an address has a pointer type there)
      const want = e.ft.ret.k === 'void' || e.ft.ret.k === 'struct' ? null : wt(e.ft.ret);
      const got = ft.ret.k === 'void' || ft.ret.k === 'struct' ? null : wt(ft.ret);
      if (want !== got && e.ft.ret.k !== 'struct' && ft.ret.k !== 'struct') {
        if (got) callNode = b.drop(callNode);
        if (want) callNode = this.seq(callNode, this.zero(want))!;
      }
    } else {
      const fsig = this.m.sig(e.ft.proto ? e.ft : { ...e.ft, params: e.args.map(a => a.type), proto: true });
      const unwind = this.m.unwindTypes.has(`${fsig.params.join(',')}>${fsig.results.join(',')}`) ? { unwind: this.pad() } : {};
      callNode = b.call_indirect(...args, this.gen(e.f), { type: this.m.typeIndex(fsig.params, fsig.results), ...unwind });
      this.m.indirect = true;
    }
    if (sret !== null) return this.seq(callNode, this.frameAddr(sret));
    return callNode;
  }

  vaStart(ap: TExpr): Node {
    if (this.vaIdx < 0) return fail(ap.pos, "'va_start' used in function with fixed arguments");
    return this.store(this.lvalue(ap), this.get(this.vaIdx));
  }

  vaArg(ap: TExpr, t: CType): Node {
    const { setup, lv } = this.stabilize(this.lvalue(ap));
    const p = this.newLocal('i32');
    const al = vaAlign(t);
    let cur = this.load(lv);
    if (al > 4) cur = this.op('i32.and', this.op('i32.add', cur, this.i32(al - 1)), this.i32(-al));
    // the caller puts each argument at an offset aligned to 4 at least, so a struct's slot is its size rounded up to 4
    const size = t.k === 'struct' ? Math.ceil(sizeOf(t) / 4) * 4 : Math.max(sizeOf(t), 4);
    const val = t.k === 'struct' ? this.get(p) : this.loadNode(t, this.get(p), 0);
    return this.seq(setup, this.set(p, cur), this.store(lv, this.op('i32.add', this.get(p), this.i32(size))), val);
  }

  builtin(e: TExpr & { k: 'builtin' }): Node {
    if (e.name === 'setjmp') {
      // its work was done where its statement was split (sjSplit); here is its value
      if (e !== this.sjSite)
        return fail(
          e.pos,
          'setjmp is supported where it is evaluated first in its statement (C11 7.13.1.1: the whole controlling expression, compared with a constant, negated, or an expression statement; also `x = setjmp(env)`), not inside a statement expression',
        );
      return this.get(this.sjvLocal);
    }
    if (e.name === 'longjmp') return this.longjmp(e);
    const a = e.args.map(x => this.gen(x));
    switch (e.name) {
      case 'sqrt':
      case 'fabs':
      case 'floor':
      case 'ceil':
      case 'trunc':
      case 'nearbyint':
      case 'rint':
      case 'copysign':
      case 'fmin':
      case 'fmax': {
        const w = wt(e.type);
        const n = { fabs: 'abs', nearbyint: 'nearest', rint: 'nearest', fmin: 'min', fmax: 'max' }[e.name as string] ?? e.name;
        return this.op(`${w}.${n}`, ...a);
      }
      case 'clz':
      case 'ctz':
      case 'popcount':
        return this.op(`i32.${e.name === 'popcount' ? 'popcnt' : e.name}`, a[0]);
      case 'clz64':
      case 'ctz64':
      case 'popcount64':
        return this.op('i32.wrap_i64', this.op(`i64.${e.name === 'popcount64' ? 'popcnt' : e.name.slice(0, 3)}`, a[0]));
      case 'bswap16': {
        const t = this.newLocal('i32');
        return this.seq(this.set(t, a[0]), this.op('i32.and', this.op('i32.or', this.op('i32.shl', this.get(t), this.i32(8)), this.op('i32.shr_u', this.get(t), this.i32(8))), this.i32(0xffff)));
      }
      case 'bswap32': {
        const t = this.newLocal('i32');
        const g = () => this.get(t);
        const byte = (sh: number, to: number) => {
          const x = this.op('i32.and', this.op('i32.shr_u', g(), this.i32(sh)), this.i32(0xff));
          return to ? this.op('i32.shl', x, this.i32(to)) : x;
        };
        return this.seq(this.set(t, a[0]), this.op('i32.or', this.op('i32.or', byte(0, 24), byte(8, 16)), this.op('i32.or', byte(16, 8), byte(24, 0))));
      }
      case 'bswap64': {
        const t = this.newLocal('i64');
        let acc: Node | null = null;
        for (let k = 0; k < 8; k++) {
          const x = this.op('i64.and', this.op('i64.shr_u', this.get(t), this.b['i64.const'](BigInt(8 * k))), this.b['i64.const'](0xffn));
          const y = this.op('i64.shl', x, this.b['i64.const'](BigInt(56 - 8 * k)));
          acc = acc ? this.op('i64.or', acc, y) : y;
        }
        return this.seq(this.set(t, a[0]), acc);
      }
      case 'ffs': {
        // ffs(x) = 32 - clz(x & -x): the lowest set bit isolated; 0 when x is 0
        const t = this.newLocal('i32');
        const low = this.op('i32.and', this.tee(t, a[0]), this.op('i32.sub', this.i32(0), this.get(t)));
        return this.op('i32.sub', this.i32(32), this.op('i32.clz', low));
      }
      case 'ffs64': {
        const t = this.newLocal('i64');
        const low = this.op('i64.and', this.tee(t, a[0]), this.op('i64.sub', this.b['i64.const'](0n), this.get(t)));
        return this.op('i32.sub', this.i32(64), this.op('i32.wrap_i64', this.op('i64.clz', low)));
      }
      case 'parity':
        return this.op('i32.and', this.op('i32.popcnt', a[0]), this.i32(1));
      case 'parity64':
        return this.op('i32.and', this.op('i32.wrap_i64', this.op('i64.popcnt', a[0])), this.i32(1));
      case 'clrsb': {
        // the redundant sign bits: clz(x ^ (x >> 31)) - 1
        const t = this.newLocal('i32');
        return this.op('i32.sub', this.op('i32.clz', this.op('i32.xor', this.tee(t, a[0]), this.op('i32.shr_s', this.get(t), this.i32(31)))), this.i32(1));
      }
      case 'clrsb64': {
        const t = this.newLocal('i64');
        const x = this.op('i64.xor', this.tee(t, a[0]), this.op('i64.shr_s', this.get(t), this.b['i64.const'](63n)));
        return this.op('i32.sub', this.op('i32.wrap_i64', this.op('i64.clz', x)), this.i32(1));
      }
      case 'signbit':
        return this.op('i32.wrap_i64', this.op('i64.shr_u', this.op('i64.reinterpret_f64', a[0]), this.b['i64.const'](63n)));
      case 'signbitf':
        return this.op('i32.shr_u', this.op('i32.reinterpret_f32', a[0]), this.i32(31));
      case 'isinf':
        return this.op('f64.eq', this.op('f64.abs', a[0]), this.b['f64.const'](0x7ff0000000000000n));
      case 'isinff':
        return this.op('f32.eq', this.op('f32.abs', a[0]), this.b['f32.const'](0x7f800000));
      case 'isnan':
      case 'isnanf': {
        const w = e.name === 'isnan' ? 'f64' : 'f32';
        const t = this.newLocal(w);
        return this.op(`${w}.ne`, this.tee(t, a[0]), this.get(t));
      }
      case 'alloca': {
        // below the stack pointer, 16-aligned; the function's frame (forced here) restores the stack pointer when it
        // returns, which frees the block
        if (this.frameSize === 0) this.frameAlloc(16, 16);
        const sp = this.op('i32.and', this.op('i32.sub', this.b['global.get']({ global: 0 }), this.op('i32.add', a[0], this.i32(15))), this.i32(-16));
        const t = this.newLocal('i32');
        return this.seq(this.b['global.set'](this.tee(t, sp), { global: 0 }), this.get(t));
      }
      case 'frame_address':
        return this.b['global.get']({ global: 0 });
      case 'trap':
        return this.b.unreachable();
      case 'memory.size':
        return this.b['memory.size']();
      case 'memory.grow':
        return this.b['memory.grow'](a[0]);
      case 'memcpy':
      case 'memmove': {
        const t = this.newLocal('i32');
        const n = a[2]!.kind === 'i32.const' ? (a[2]!.attrs as { value: number }).value : -1;
        if (n > 0 && n <= (this.m.opts.inlineCopy ?? 0)) return this.seq(this.inlineCopy(this.tee(t, a[0]!), a[1]!, n, 1), this.get(t));
        return this.seq(this.b['memory.copy'](this.tee(t, a[0]), a[1], a[2]), this.get(t));
      }
      case 'memset': {
        const t = this.newLocal('i32');
        return this.seq(this.b['memory.fill'](this.tee(t, a[0]), a[1], a[2]), this.get(t));
      }
    }
    return fail(e.pos, `unsupported builtin '${e.name}'`);
  }

  /** an expression evaluated for its side effects only */
  genVoid(e: TExpr): Node {
    return this.at(e.pos, () => {
      switch (e.k) {
        case 'assign':
          return this.assign(e, false);
        case 'opassign':
          return this.opassign(e, false);
        case 'incdec':
          return this.incdec(e, false);
        case 'comma':
          return this.seq(this.genVoid(e.l), this.genVoid(e.r));
        case 'cast':
          if (e.type.k === 'void' || isInteger(e.type) || e.type.k === 'ptr' || isFloat(e.type)) return this.genVoid(e.e);
          break;
        case 'cond':
          return this.b.if(this.cond(e.c), this.b.seq(this.genVoid(e.a)), this.b.seq(this.genVoid(e.b)), { label: this.label(), type: '' });
        case 'logic': {
          const c = this.cond(e.l);
          const r = this.genVoid(e.r);
          return e.op === '&&'
            ? this.b.if(c, this.b.seq(r), this.b.seq(), { label: this.label(), type: '' })
            : this.b.if(c, this.b.seq(), this.b.seq(r), { label: this.label(), type: '' });
        }
        case 'stmtexpr':
          return this.seq(...e.body.map(s => this.stmt(s)), e.last ? this.genVoid(e.last) : null);
        case 'int':
        case 'float':
        case 'str':
          return this.b.nop();
        case 'var':
        case 'rval':
          if (e.type.k === 'struct' || (e.k === 'rval' && e.e.k === 'var')) return this.b.nop();
          break;
        case 'va_start':
        case 'va_copy':
          return this.gen(e);
        case 'builtin':
          if (e.type.k === 'void') return this.gen(e);
          break;
        case 'call': {
          const n = this.call(e);
          return e.type.k === 'void' || e.type.k === 'struct' ? (e.type.k === 'struct' ? this.b.drop(n) : n) : this.b.drop(n);
        }
      }
      if (e.type.k === 'void') return this.gen(e);
      return this.b.drop(this.gen(e));
    });
  }

  // ------------------------------------------------------------------ initializers
  /** initialize an object in memory at base()+off: zero it, then store each item */
  initObject(t: CType, base: () => Node, off: number, items: InitItem[]): Node {
    const size = sizeOf(t);
    const out: Node[] = [];
    const whole = items.length === 1 && items[0].offset === 0 && (items[0].type.k === 'struct' ? sizeOf(items[0].type) === size : false);
    if ((t.k === 'struct' || t.k === 'array') && !whole && !coversAll(t, items))
      out.push(this.b['memory.fill'](off ? this.op('i32.add', base(), this.i32(off)) : base(), this.i32(0), this.i32(size)));
    for (const it of items) out.push(this.initItem(base, off, it));
    return this.seq(...out) ?? this.b.nop();
  }

  initItem(base: () => Node, off: number, it: InitItem): Node {
    return this.at(it.e.pos, () => {
      const o = off + it.offset;
      const addr = () => (o ? this.op('i32.add', base(), this.i32(o)) : base());
      if (it.e.k === 'str' && it.type.k === 'array') {
        const lit = it.e.lit;
        const n = Math.min(it.type.n ?? lit.units.length, lit.units.length) * lit.size;
        return this.copy(addr(), this.i32(this.m.strAddr.get(lit)!), n);
      }
      if (it.type.k === 'struct') return this.copy(addr(), this.gen(it.e), sizeOf(it.type), alignOf(it.type));
      const lv: LV = { k: 'mem', base: null, stable: base, offset: o, type: it.type, bits: it.bits };
      return this.store(lv, this.gen(it.e));
    });
  }

  // ------------------------------------------------------------------ statements (structured)
  stmt(s: TStmt): Node {
    return this.at(s.pos, () => this.stmt_(s));
  }

  stmt_(s: TStmt): Node {
    const b = this.b;
    switch (s.k) {
      case 'block':
        return b.seq(...s.items.map(x => this.stmt(x)));
      case 'expr':
        return this.genVoid(s.e);
      case 'empty':
        return b.nop();
      case 'decl':
        return this.decl(s);
      case 'if':
        return b.if(this.cond(s.cond), b.seq(this.stmt(s.then)), b.seq(...(s.else ? [this.stmt(s.else)] : [])), { label: this.label(), type: '' });
      case 'while':
        return this.loop(s.cond, null, s.body, false);
      case 'for': {
        const init = s.init ? this.stmt(s.init) : null;
        return this.seq(init, this.loop(s.cond, s.step, s.body, false));
      }
      case 'do':
        return this.loop(s.cond, null, s.body, true);
      case 'switch':
        return this.switch_(s);
      case 'case':
        return this.stmt(s.body);
      case 'label':
        // in the basic-block scheme labels are lowered by lower(); one that gets here is inside an expression
        if (this.cfg) return fail(s.pos, 'a label inside a statement expression is not supported');
        return this.stmt(s.body);
      case 'goto':
        return fail(s.pos, this.cfg ? "'goto' inside a statement expression is not supported" : 'internal: goto in a structured function');
      case 'break': {
        const j = this.jumps[this.jumps.length - 1];
        j.brkUsed = true;
        return b.br({ label: j.brk });
      }
      case 'continue': {
        for (let k = this.jumps.length - 1; k >= 0; k--)
          if (this.jumps[k].cont !== null) {
            this.jumps[k].contUsed = true;
            return b.br({ label: this.jumps[k].cont });
          }
        return fail(s.pos, "internal: 'continue' outside a loop");
      }
      case 'return':
        return this.returnStmt(s.e);
    }
  }

  returnStmt(e: TExpr | null): Node {
    if (!e) return this.ret(null);
    const ft = this.f.sym.type as CType & { k: 'func' };
    if (ft.ret.k === 'struct') return this.seq(this.copy(this.get(this.sretIdx), this.gen(e), sizeOf(ft.ret), alignOf(ft.ret)), this.ret(null));
    if (e.type.k === 'void') return this.seq(this.genVoid(e), this.ret(null));
    return this.ret(this.gen(e));
  }

  decl(s: TStmt & { k: 'decl' }): Node {
    const sym = s.sym;
    if (!s.init) return this.b.nop();
    const cg = sym.cg as SymCg;
    if (cg.k === 'local') {
      const it = s.init[0];
      if (!it) return this.set(cg.idx, sym.type.k === 'float' ? this.floatConst(0, wt(sym.type)) : wt(sym.type) === 'i64' ? this.b['i64.const'](0n) : this.i32(0));
      return this.set(cg.idx, this.gen(it.e));
    }
    if (cg.k !== 'frame') return fail(s.pos, 'internal: bad local storage');
    if (sym.type.k !== 'struct' && sym.type.k !== 'array' && s.init.length === 1 && !s.init[0].bits)
      return this.storeNode(sym.type, this.fp(), cg.off, this.gen(s.init[0].e));
    return this.initObject(sym.type, () => this.fp(), cg.off, s.init);
  }

  /** while (cond) body; for (; cond; step) body; do body while (cond) — rotated: the test is at the bottom */
  loop(cond: TExpr | null, step: TExpr | null, body: TStmt, isDo: boolean): Node {
    const b = this.b;
    const brk = this.label(),
      top = this.label(),
      cont = this.label();
    const j = { brk, cont, contUsed: false, brkUsed: false };
    this.jumps.push(j);
    const bodyNode = this.stmt(body);
    this.jumps.pop();
    const inner = j.contUsed ? b.blk(bodyNode, { label: cont, type: '' }) : bodyNode;
    const stepNode = step ? this.genVoid(step) : null;
    const back = cond ? b.br_if(this.cond(cond), { label: top }) : b.br({ label: top });
    const lp = b.loop(...[inner, stepNode, back].filter(Boolean), { label: top, type: '' });
    if (!cond || isDo) return j.brkUsed ? b.blk(lp, { label: brk, type: '' }) : lp;
    // the entry test: skip the loop when the condition is false at the start
    const c0 = this.cond(cond);
    return b.blk(b.br_if(this.op('i32.eqz', c0), { label: brk }), lp, { label: brk, type: '' });
  }

  switch_(s: TStmt & { k: 'switch' }): Node {
    const b = this.b;
    const w = wt(s.e.type);
    const t = this.newLocal(w);
    const setV = this.set(t, this.gen(s.e));
    const brk = this.label();
    const j = { brk, cont: null, contUsed: false, brkUsed: true };
    // the top-level items, split into segments at case labels
    const items = s.body.k === 'block' ? s.body.items : [s.body];
    const segs: { label: number | null; caseId: number | null; nodes: Node[] }[] = [{ label: null, caseId: null, nodes: [] }];
    const caseLabel = new Map<number, number>();
    this.jumps.push(j);
    for (const it0 of items) {
      let it: TStmt = it0;
      while (it.k === 'case' || it.k === 'label') {
        if (it.k === 'case') {
          const l = this.label();
          caseLabel.set(it.label.id, l);
          segs.push({ label: l, caseId: it.label.id, nodes: [] });
        }
        it = it.body;
      }
      segs[segs.length - 1].nodes.push(this.stmt(it));
    }
    this.jumps.pop();
    // dispatch
    const dflt = s.cases.find(c => c.isDefault);
    const dfltLabel = dflt ? caseLabel.get(dflt.id)! : brk;
    const cases = s.cases.filter(c => !c.isDefault);
    let dispatch: Node[];
    const values: bigint[] = [];
    for (const c of cases) for (let v = c.lo; v <= c.hi && values.length < 10000; v++) values.push(v);
    const min = values.length ? values.reduce((a, x) => (x < a ? x : a)) : 0n;
    const max = values.length ? values.reduce((a, x) => (x > a ? x : a)) : 0n;
    const range = Number(max - min) + 1;
    if (w === 'i32' && cases.length >= 4 && range <= 4096 && range <= 3 * values.length + 4) {
      const labels: number[] = new Array(range).fill(dfltLabel);
      for (const c of cases) for (let v = c.lo; v <= c.hi; v++) labels[Number(v - min)] = caseLabel.get(c.id)!;
      const idx = min === 0n ? this.get(t) : this.op('i32.sub', this.get(t), this.i32(Number(BigInt.asIntN(32, min))));
      dispatch = [b.br_table(idx, { labels, dflt: dfltLabel })];
    } else {
      dispatch = [];
      const k = (v: bigint) => (w === 'i64' ? b['i64.const'](BigInt.asIntN(64, v)) : this.i32(Number(BigInt.asIntN(32, v))));
      for (const c of cases) {
        const l = caseLabel.get(c.id)!;
        const test =
          c.lo === c.hi
            ? this.op(`${w}.eq`, this.get(t), k(c.lo))
            : this.op(`${w}.le_u`, this.op(`${w}.sub`, this.get(t), k(c.lo)), k(c.hi - c.lo));
        dispatch.push(b.br_if(test, { label: l }));
      }
      dispatch.push(b.br({ label: dfltLabel }));
    }
    // nest: block(case n) … block(case 1) block(case 0) dispatch end, code 0 end, code 1 …
    let acc: Node = b.seq(...dispatch, ...segs[0].nodes);
    for (let i = 1; i < segs.length; i++) acc = b.seq(b.blk(acc, { label: segs[i].label!, type: '' }), ...segs[i].nodes);
    return b.seq(setV, b.blk(acc, { label: brk, type: '' }));
  }

  // ------------------------------------------------------------------ the basic-block scheme
  newBB(): BB {
    return { id: this.bbs++, stmts: [], term: null, placed: false };
  }
  startBB(bb: BB): void {
    if (this.cur && !this.cur.term) this.cur.term = { k: 'jump', to: bb };
    if (!bb.placed) {
      bb.placed = true;
      this.order.push(bb);
    }
    this.cur = bb;
  }
  emit(n: Node): void {
    if (!this.cur || this.cur.term) this.startBB(this.newBB());
    this.cur!.stmts.push(n);
  }
  /** end the current block with a jump, unless it already ends (then what follows is unreachable) */
  jumpTo(bb: BB): void {
    if (this.cur && !this.cur.term) this.cur.term = { k: 'jump', to: bb };
  }
  terminate(t: Term): void {
    if (!this.cur || this.cur.term) this.startBB(this.newBB());
    this.cur!.term = t;
  }
  labelOf(name: string): BB {
    let bb = this.labelBB.get(name);
    if (!bb) this.labelBB.set(name, (bb = this.newBB()));
    return bb;
  }

  lower(s: TStmt): void {
    this.at(s.pos, () => this.lower_(s));
  }

  lower_(s: TStmt): void {
    switch (s.k) {
      case 'block':
        for (const x of s.items) this.lower(x);
        return;
      case 'expr':
      case 'decl':
      case 'empty':
        this.sjSplit(s.k === 'expr' ? s.e : s.k === 'decl' ? s.init : null);
        this.emit(this.stmt(s));
        return;
      case 'if': {
        const then = this.newBB(),
          join = this.newBB();
        const els = s.else ? this.newBB() : join;
        this.sjSplit(s.cond);
        this.terminate({ k: 'cond', c: this.cond(s.cond), t: then, f: els });
        this.startBB(then);
        this.lower(s.then);
        if (s.else) {
          this.jumpTo(join);
          this.startBB(els);
          this.lower(s.else);
        }
        this.startBB(join);
        return;
      }
      case 'while':
      case 'for':
      case 'do': {
        if (s.k === 'for' && s.init) this.lower(s.init);
        const head = this.newBB(),
          body = this.newBB(),
          next = this.newBB(),
          exit = this.newBB();
        const cond = s.cond;
        if (s.k === 'do') this.startBB(body);
        else {
          this.startBB(head);
          if (cond) {
            this.sjSplit(cond);
            this.terminate({ k: 'cond', c: this.cond(cond), t: body, f: exit });
          }
          this.startBB(body);
        }
        this.bbJumps.push({ brk: exit, cont: next });
        this.lower(s.body);
        this.bbJumps.pop();
        this.startBB(next);
        if (s.k === 'for' && s.step) {
          this.sjSplit(s.step);
          this.emit(this.genVoid(s.step));
        }
        if (s.k === 'do') {
          this.sjSplit(s.cond);
          this.terminate({ k: 'cond', c: this.cond(s.cond), t: body, f: exit });
        }
        else this.terminate({ k: 'jump', to: head });
        this.startBB(exit);
        return;
      }
      case 'switch': {
        const w = wt(s.e.type);
        const t = this.newLocal(w);
        this.sjSplit(s.e);
        this.emit(this.set(t, this.gen(s.e)));
        const exit = this.newBB();
        let dflt = exit;
        const cases: { lo: bigint; hi: bigint; to: BB }[] = [];
        for (const c of s.cases) {
          const bb = this.newBB();
          this.caseBB.set(c.id, bb);
          if (c.isDefault) dflt = bb;
          else cases.push({ lo: c.lo, hi: c.hi, to: bb });
        }
        this.terminate({ k: 'switch', v: () => this.get(t), wide: w === 'i64', cases, dflt });
        this.bbJumps.push({ brk: exit, cont: null });
        this.lower(s.body);
        this.bbJumps.pop();
        this.startBB(exit);
        return;
      }
      case 'case':
        this.startBB(this.caseBB.get(s.label.id)!);
        this.lower(s.body);
        return;
      case 'label':
        this.startBB(this.labelOf(s.name));
        this.lower(s.body);
        return;
      case 'goto':
        this.terminate({ k: 'jump', to: this.labelOf(s.name) });
        return;
      case 'break':
        this.terminate({ k: 'jump', to: this.bbJumps[this.bbJumps.length - 1].brk });
        return;
      case 'continue': {
        for (let k = this.bbJumps.length - 1; k >= 0; k--)
          if (this.bbJumps[k].cont) {
            this.terminate({ k: 'jump', to: this.bbJumps[k].cont! });
            return;
          }
        fail(s.pos, "internal: 'continue' outside a loop");
        return;
      }
      case 'return':
        this.sjSplit(s.e);
        this.terminate({ k: 'ret', node: this.returnStmt(s.e) });
        return;
    }
  }

  /**
   * a dense i32 switch whose targets all lie after its block, as one br_table (the structured switch's rule: at least
   * 4 cases, a range of at most 4096 values and at most 3 per case value plus 4), or null: then a chain of br_ifs.
   * A target before the block would need the dispatch, so such a switch keeps the chain. (sqlite3VdbeExec's and
   * luaV_execute's opcode switches are in functions with goto: one compare per case before.)
   */
  switchTable(t: Term & { k: 'switch' }, from: number, index: Map<BB, number>, X: number[]): Node | null {
    if (t.wide || t.cases.length < 4) return null;
    const after = (bb: BB) => index.get(bb)! > from;
    if (!after(t.dflt) || !t.cases.every(c => after(c.to))) return null;
    let n = 0;
    let min = t.cases[0].lo,
      max = t.cases[0].hi;
    for (const c of t.cases) {
      n += Number(c.hi - c.lo) + 1;
      if (c.lo < min) min = c.lo;
      if (c.hi > max) max = c.hi;
      if (n > 4096) return null;
    }
    const range = Number(max - min) + 1;
    if (range > 4096 || range > 3 * n + 4) return null;
    const dflt = X[index.get(t.dflt)!];
    const labels: number[] = new Array(range).fill(dflt);
    for (const c of t.cases) for (let v = c.lo; v <= c.hi; v++) labels[Number(v - min)] = X[index.get(c.to)!];
    const idx = min === 0n ? t.v() : this.op('i32.sub', t.v(), this.i32(Number(BigInt.asIntN(32, min))));
    return this.b.br_table(idx, { labels, dflt });
  }

  cfgBody(body: TStmt): Node {
    const b = this.b;
    const entry = this.newBB();
    this.startBB(entry);
    this.lower(body);
    // every block that was jumped to is placed; unplaced ones (never started) get placed at the end, empty
    const all = [...this.order];
    const index = new Map(all.map((bb, i) => [bb, i] as const));
    const place = (bb: BB) => {
      if (!index.has(bb)) {
        index.set(bb, all.length);
        all.push(bb);
      }
    };
    for (let i = 0; i < all.length; i++) {
      const t = all[i].term;
      if (!t) continue;
      if (t.k === 'jump') place(t.to);
      else if (t.k === 'cond') {
        place(t.t);
        place(t.f);
      } else if (t.k === 'switch') {
        for (const c of t.cases) place(c.to);
        place(t.dflt);
      }
    }
    const n = all.length;
    const state = this.newLocal('i32');
    const L = this.label();
    const X = all.map(() => this.label());
    let backward = false;
    // The dispatch enters only the blocks that need it: the entry (state 0), the targets of backward jumps and the
    // landing blocks of setjmp sites, numbered in the order they are found. A br_table over every block would make
    // every block a successor of the loop's head for the engines, which then see every local that some block reads
    // before writing it as live around the whole loop: sqlite3VdbeExec (1600 blocks, 547 locals) made apps/wasm's
    // register allocator exceed the size of a JavaScript Set with its interference graph.
    const entries = [0];
    const entryOf = new Map<number, number>([[0, 0]]);
    const enter = (j: number): number => {
      let k = entryOf.get(j);
      if (k === undefined) {
        entryOf.set(j, (k = entries.length));
        entries.push(j);
      }
      return k;
    };
    for (const { bb } of this.sjSites) enter(index.get(bb)!);
    const jump = (from: number, to: BB): Node | null => {
      const j = index.get(to)!;
      if (j === from + 1) return null;
      if (j > from) return b.br({ label: X[j] });
      backward = true;
      return b.seq(this.set(state, this.i32(enter(j))), b.br({ label: L }));
    };
    const condJump = (from: number, c: Node, to: BB): Node => {
      const j = index.get(to)!;
      if (j > from) return b.br_if(c, { label: X[j] });
      return b.if(c, b.seq(jump(from, to)!), b.seq(), { label: this.label(), type: '' });
    };
    const code = all.map((bb, i) => {
      const out: Node[] = [...bb.stmts];
      const t = bb.term;
      if (t) {
        if (t.k === 'jump') {
          const jn = jump(i, t.to);
          if (jn) out.push(jn);
        } else if (t.k === 'cond') {
          const ft = index.get(t.f)!;
          if (ft > i || index.get(t.t)! <= i) {
            out.push(condJump(i, t.c, t.t));
            const jn = jump(i, t.f);
            if (jn) out.push(jn);
          } else {
            out.push(condJump(i, this.op('i32.eqz', t.c), t.f));
            const jn = jump(i, t.t);
            if (jn) out.push(jn);
          }
        } else if (t.k === 'switch') {
          const w = t.wide ? 'i64' : 'i32';
          const k = (v: bigint) => (t.wide ? b['i64.const'](BigInt.asIntN(64, v)) : this.i32(Number(BigInt.asIntN(32, v))));
          const table = this.switchTable(t, i, index, X);
          if (table) {
            out.push(table);
            return out;
          }
          for (const c of t.cases) {
            const test = c.lo === c.hi ? this.op(`${w}.eq`, t.v(), k(c.lo)) : this.op(`${w}.le_u`, this.op(`${w}.sub`, t.v(), k(c.lo)), k(c.hi - c.lo));
            out.push(condJump(i, test, c.to));
          }
          const jn = jump(i, t.dflt);
          if (jn) out.push(jn);
        } else out.push(t.node);
      } else if (i < n - 1 || (this.sj && this.padLabel >= 0)) {
        // falls off the end of the function from the middle of the layout (or at the end, before a pad): return
        out.push(this.fallOff());
      }
      return out;
    });
    let acc: Node = b.blk(b.br_table(this.get(state), { labels: entries.map(j => X[j]), dflt: X[0] }), { label: X[0], type: '' });
    for (let i = 0; i < n; i++) acc = i < n - 1 ? b.blk(acc, ...code[i], { label: X[i + 1], type: '' }) : b.seq(acc, ...code[i]);
    // setjmp: each site's jmp_buf names the dispatch entry of the block where its statement continues
    for (const { bb, site } of this.sjSites) site.setAttr('value', entryOf.get(index.get(bb)!)!);
    const loop = !this.sj || this.padLabel < 0 ? b.loop(acc, { label: L, type: '' }) : this.padLoop(acc, L, state);
    // the state is 0 on entry: set it, rather than rely on wasm's zeroed locals, so that the function never reads a
    // local before writing it, which the passes may assume (tre.ts jumps back to the start of the body instead of
    // calling, with the locals as the last iteration left them: a stale state dispatched to the block of the last
    // backward jump; a setjmp's landing pad writes it too). Otherwise nothing writes the state, and it stays 0.
    return backward || this.sj ? b.seq(this.set(state, this.i32(0)), loop) : loop;
  }

  /** the dispatch loop of a function with setjmp, with its pad */
  padLoop(acc: Node, L: number, state: number): Node {
    const b = this.b;
    // the pad of a function with setjmp, in the dispatch loop: an unwinding to this activation lands at its site (the
    // setjmp's value, the stack pointer of the setjmp's time, the unwinding over), any other one leaves
    const land = b.if(
      this.op('i32.eq', b['global.get']({ global: G_JTOK }), this.get(this.tokLocal)),
      b.seq(
        this.set(this.sjvLocal, b['global.get']({ global: G_JVAL })),
        b['global.set'](b['global.get']({ global: G_JSP }), { global: 0 }),
        b['global.set'](this.i32(0), { global: G_JTOK }),
        this.set(state, b['global.get']({ global: G_JSITE })),
        b.br({ label: L }),
      ),
      b.seq(),
      { label: this.label(), type: '' },
    );
    return b.loop(b.blk(acc, { label: this.padLabel, type: '' }), land, this.unwindAction(), { label: L, type: '' });
  }

  /** what falling off the end of the function does: return (with 0 when it owes a value; see run()) */
  fallOff(): Node {
    if (!this.results.length) return this.ret(null);
    return this.ret(this.zero(this.results[0]));
  }
}

const promoteInt = (t: CType): CType => (t.k === 'int' && t.rank < 3 ? T.int : t.k === 'enum' ? t.e.base : t);

/**
 * the setjmp of a statement-level expression (or an initializer list), or null. It must be where it can be evaluated
 * before everything else in the statement, since the statement's rest runs again at each return of the setjmp:
 * not in the right operand of `&&`, `||` or a comma, not in an arm of `?:`, not in a statement expression; one per
 * statement. (C11 7.13.1.1 allows less: the whole controlling expression, compared with a constant, negated, or a
 * whole expression statement.)
 */
function findSetjmp(x: unknown): (TExpr & { k: 'builtin' }) | null {
  let found: (TExpr & { k: 'builtin' }) | null = null;
  const visit = (y: unknown, first: boolean): void => {
    if (!y || typeof y !== 'object') return;
    if (Array.isArray(y)) {
      for (const z of y) visit(z, first);
      return;
    }
    const o = y as Record<string, unknown>;
    if (typeof o.k === 'string' && 'type' in o && 'pos' in o) {
      const e = o as unknown as TExpr;
      if (e.k === 'builtin' && e.name === 'setjmp') {
        if (found) fail(e.pos, 'two setjmp calls in one statement are not supported');
        if (!first) fail(e.pos, 'setjmp is not supported here: it must be evaluated before the rest of its statement (C11 7.13.1.1), not after `&&`, `||` or a comma, in an arm of `?:` or in a statement expression');
        found = e;
        visit(e.args, false);
        return;
      }
      if (e.k === 'logic' || e.k === 'comma') {
        visit(e.l, first);
        visit(e.r, false);
        return;
      }
      if (e.k === 'cond') {
        visit(e.c, first);
        visit(e.a, false);
        visit(e.b, false);
        return;
      }
      if (e.k === 'stmtexpr') {
        visit(e.body, false);
        visit(e.last, false);
        return;
      }
    }
    for (const k of Object.keys(o)) if (!SKIP.has(k)) visit(o[k], first);
  };
  visit(x, true);
  return found;
}

/** do the items write every byte of the object? (then it needs no zeroing first) */
function coversAll(t: CType, items: InitItem[]): boolean {
  const size = sizeOf(t);
  if (size > 256) return false;
  const seen = new Uint8Array(size);
  for (const it of items) {
    if (it.bits) return false;
    const n = it.e.k === 'str' && it.type.k === 'array' ? sizeOf(it.type) : sizeOf(it.type);
    if (it.e.k === 'str' && it.type.k === 'array' && (it.type.n ?? 0) > it.e.lit.units.length) return false;
    for (let i = 0; i < n; i++) seen[it.offset + i] = 1;
  }
  return seen.every(x => x === 1);
}
