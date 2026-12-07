// lower.ts — the typed AST to mid (@go-go-golems/ctk-mid), the SSA IR on blocks with parameters that the optimizer, the
// native backends and the Wasm emitter read; plus everything a module needs around its code: which functions and
// globals are reachable, function indices, types, imports and exports, the function table, the static data area, the
// stack. The result is a module description (a WasmModule without its code section) and a mid module, the shape
// apps/wasm's interpreter instantiates and ctk-backend compiles.
//
// Storage. A scalar local whose address is never taken (and that is not volatile) is an SSA variable of the builder
// (mid's `SsaBuilder`, Braun et al.): reads and writes give SSA values and block parameters, with no memory. Everything
// else (address-taken and volatile locals, structs, arrays, compound literals, the copies the ABI makes) is a
// `stack.slot` of the function's frame (`frame.enter` … `frame.leave`), which mid's legalization lays out on the shadow
// stack below `__stack_pointer`. A static object's address is a `global.addr` (its symbol, address and size), a
// function's a `func.addr` (its table slot).
//
// Pointers are mid's `ptr`: pointer arithmetic is `ptr.add`, and a pointer used as a number (compared, subtracted,
// masked, stored) goes through `ptr.toint`, a number used as a pointer through `ptr.fromint`; at run time both are the
// identity. Every expression's value has the mid type of its C type (`wt`), which `gen` enforces.
//
// Facts (design §4.3): `nsw` on signed `+`, `-`, `*`, unary minus and `++`/`--` (C makes their overflow undefined),
// unless -fwrapv; not on `<<` (GCC defines signed left shifts beyond what C does); `inbounds` on pointer arithmetic and
// on the address of a member or element, unless -fwrapv-pointer; `exact` on the division of a pointer difference by the element size;
// `volatile` on every load and store of a volatile object; `noalias` (meta.paramFacts) on a `restrict` pointer
// parameter.
//
// Control flow. Every statement is lowered to blocks: `if`, loops, `switch`, `break`, `continue` and `goto` are jumps
// and branches, and `&&`, `||` and `?:` too (a value is a parameter of the block where the arms meet). A label is a
// block, so a `goto` is a jump: any jump, into or out of loops, forward or backward, with no dispatch. Loops are
// rotated (the test at the bottom, with a copy guarding the entry); a dense `switch` is a mid `switch` (a jump table),
// a sparse one a chain of compares.
//
// setjmp and longjmp (CTK-011; design: CTK-015's design doc §4.6). WebAssembly cannot leave several frames at once, so a
// longjmp unwinds by returning: `__builtin_longjmp(env, v)` (the library's longjmp) stores the target in globals and
// sets $jtok, the target activation's token, which is never 0; every call to a function that may unwind is followed
// by `br $jtok, pad, cont`, and the function's pad returns (giving its frame back), or, in the function whose
// activation the token names, lands: the setjmp's value is set, the stack pointer is restored, and a `switch` on the
// site jumps to the block where the setjmp's statement continues, which takes the setjmp's value as a parameter. Which
// functions may unwind is decided over the whole program (ProgramLower.unwindAnalysis), so a program that never calls
// longjmp compiles as if none of this existed.

import type { AnyBuilder, AnyValue, Block as TkBlock, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { Mid, SsaBuilder, WASM2 } from '@go-go-golems/ctk-mid';
import type { Features, FuncType, MidIR, MidType, ModuleMeta, ParamFacts, ValType, WasmModule } from '@go-go-golems/ctk-mid';
import { fail } from './diag.ts';
import type { Pos } from './diag.ts';
import { constValue } from './sema.ts';
import type { ConstVal } from './sema.ts';
import { T, alignOf, signBit, complexPart, intOf, isComplex, isFloat, isInteger, isVolatile, runtimeSized, sizeOf, wasmType } from './types.ts';
import type { CType, Field } from './types.ts';
import type { InitItem, StrLit, Sym, TExpr, TFunc, TStmt, TUnit } from './tast.ts';
import { single } from './link.ts';
import type { Program } from './link.ts';

type Value = AnyValue;
type Block = TkBlock<any>;

export const DATA_BASE = 1024;
export const STACK_SIZE = 65536;

/** the globals: __stack_pointer, __heap_base, then setjmp/longjmp's in a module that uses them */
export const G_SP = 0;
export const G_HEAP_BASE = 1;
export const G_JTOK = 2; // the token of the activation a longjmp unwinds to; 0 when no longjmp is unwinding
export const G_JSITE = 3; // the landing site: the index of the setjmp in its function
export const G_JVAL = 4; // the value setjmp returns there (never 0)
export const G_JSP = 5; // the stack pointer when the target's setjmp was called
export const G_JCTR = 6; // the last token given to an activation of a function with setjmp
export const SJLJ_GLOBALS = 5;
/** a jmp_buf's words (libc/overlay/include/setjmp.h): the activation's token, the site, the stack pointer */
const JB_TOKEN = 0,
  JB_SITE = 4,
  JB_SP = 8;

export interface LowerOptions {
  stackSize?: number;
  /** -fwrapv: signed arithmetic wraps, so it gets no `nsw` */
  wrapv?: boolean;
  /** -fwrapv-pointer (GCC's): pointer arithmetic wraps, so `ptr.add` gets no `inbounds` */
  wrapvPointer?: boolean;
  /** source lines by file, for the text of provenance positions */
  sources?: Map<string, string[]>;
  /** export `main` (freestanding modules; a WASI command exports `_start` instead) */
  exportMain?: boolean;
  /** an undefined function becomes an import from `env` (as wasm-ld --allow-undefined); else it is an error */
  allowUndefined?: boolean;
  /** lower every function and global the program defines, reached or not (the C library's build checks its members) */
  everything?: boolean;
}

/** a program in mid: what apps/wasm's interpreter instantiates and ctk-backend compiles */
export interface MidProgram {
  /** the module around the code: types, imports, function types, table, memory, globals, exports, data; no code */
  module: WasmModule;
  /** the functions, in mid */
  ir: ModuleOf<MidIR>;
  features: Features;
}

/** whether a local or parameter lives in the frame: its address is taken, or it is volatile (each access is one) */
const inFrame = (s: Sym): boolean => s.addrTaken || isVolatile(s.type);

/** a lowered program */
export interface Lowered extends MidProgram {
  /** symbol addresses, for listings */
  addresses: Map<Sym, number>;
  /**
   * the static objects (their `global.addr` symbol) whose address an initializer of static data holds: with the
   * program's code, the only places such an address can come from (mid's optimizer, OptOptions.wholeProgram)
   */
  addressedInData: Set<string>;
  /** the functions in the table (their indices), the only ones an indirect call can reach */
  tableFunctions: number[];
  stackTop: number;
  dataEnd: number;
}

/** the mid type holding a value of C type t: `ptr` for a pointer, and for what is handled by its address (an array, a
   struct, a function) */
const wt = (t: CType): MidType => (t.k === 'ptr' || t.k === 'array' || t.k === 'struct' || t.k === 'func' ? 'ptr' : (wasmType(t) ?? 'i32'));
/** the Wasm type of a value of C type t, in the module's function types (a pointer is an i32 in wasm32) */
const vt = (t: CType): ValType => {
  const m = wt(t);
  return m === 'ptr' ? 'i32' : m;
};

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

/** lower a whole program (link.ts), or one unit on its own */
export function lower(prog: Program | TUnit, opts: LowerOptions = {}): Lowered {
  return new ProgramLower('canon' in prog ? prog : single(prog), opts).run();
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
/**
 * the symbols wasm-ld defines, which the C library declares: the end of the static data, the heap's start (above the
 * stack) and the end of the initial memory (dlmalloc's first segment is __heap_base..__heap_end), the stack's bounds
 */
const LINKER_SYMS = new Set(['__heap_base', '__heap_end', '__data_end', '__global_base', '__stack_low', '__stack_high']);

// ------------------------------------------------------------------ float constants
/**
 * the bits of a float constant computed at translation time. A NaN is the canonical quiet NaN with the sign sema gave
 * it (types.ts quietNaN: positive when folding made it, as clang folds `0.0f/0.0f`, musl's NAN without __GNUC__)
 */
function f32Bits(v: number): number {
  if (Number.isNaN(v)) return signBit(v) ? 0xffc00000 : 0x7fc00000;
  const dv = new DataView(new ArrayBuffer(4));
  dv.setFloat32(0, v, true);
  return dv.getUint32(0, true);
}
function f64Bits(v: number): bigint {
  if (Number.isNaN(v)) return signBit(v) ? 0xfff8000000000000n : 0x7ff8000000000000n;
  const dv = new DataView(new ArrayBuffer(8));
  dv.setFloat64(0, v, true);
  return dv.getBigUint64(0, true);
}

// ------------------------------------------------------------------ walking the typed AST
const SKIP = new Set(['type', 'pos', 'sym', 'lit', 'field', 'label', 'ft', 'cases', 'helper']);
/** visit every expression node under x (statements, expressions, initializer items) */
export function walk(x: unknown, f: (e: TExpr) => boolean | void): void {
  if (!x || typeof x !== 'object') return;
  if (Array.isArray(x)) {
    for (const y of x) walk(y, f);
    return;
  }
  const o = x as Record<string, unknown>;
  if (typeof o.k === 'string' && 'type' in o && 'pos' in o && f(o as unknown as TExpr) === false) return;
  for (const k of Object.keys(o)) if (!SKIP.has(k)) walk(o[k], f);
}

const labelCache = new WeakMap<object, boolean>();
/** whether a statement or expression holds a label or a case label (code after a jump that is reachable again) */
function hasLabels(x: unknown): boolean {
  if (!x || typeof x !== 'object') return false;
  const cached = labelCache.get(x);
  if (cached !== undefined) return cached;
  let r = false;
  if (Array.isArray(x)) r = x.some(hasLabels);
  else {
    const o = x as Record<string, unknown>;
    if ((o.k === 'label' || o.k === 'case') && !('type' in o)) r = true;
    else for (const k of Object.keys(o)) if (!SKIP.has(k) && hasLabels(o[k])) {
      r = true;
      break;
    }
  }
  labelCache.set(x, r);
  return r;
}

/**
 * the variable length arrays in scope at each label of a function body, outermost first (the declarations; their scope
 * is the rest of their block or statement expression). A goto that leaves some gives their stack back; one that would
 * enter one's scope is refused (C11 6.8.6.1p1), as is a case label inside one that its switch is outside (6.8.4.2p2).
 * Walks the tree as stmt_ lowers it: blocks and statement expressions end scopes, a declaration starts one.
 */
function vlaScopes(body: TStmt): Map<string, TStmt[]> {
  const labels = new Map<string, TStmt[]>();
  const gotos: { name: string; pos: Pos; chain: TStmt[] }[] = [];
  const chain: TStmt[] = [];
  const switches: number[] = [];
  const scope = (items: unknown[], last?: unknown): void => {
    const mark = chain.length;
    for (const x of items) walk(x);
    walk(last);
    chain.length = mark;
  };
  const walk = (x: unknown): void => {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) {
      for (const y of x) walk(y);
      return;
    }
    const o = x as Record<string, unknown>;
    const stmt = !('type' in o);
    if (stmt && o.k === 'block') return scope(o.items as unknown[]);
    if (o.k === 'stmtexpr') return scope(o.body as unknown[], o.last);
    if (stmt && o.k === 'label') labels.set(o.name as string, [...chain]);
    if (stmt && o.k === 'goto') gotos.push({ name: o.name as string, pos: o.pos as Pos, chain: [...chain] });
    if (stmt && o.k === 'case' && chain.length > switches[switches.length - 1])
      fail(o.pos as Pos, 'cannot jump from switch statement to this case label: it bypasses the declaration of a variable length array');
    if (stmt && o.k === 'switch') {
      walk(o.e);
      switches.push(chain.length);
      walk(o.body);
      switches.pop();
      return;
    }
    for (const k of Object.keys(o)) if (!SKIP.has(k)) walk(o[k]);
    if (stmt && o.k === 'decl' && o.vlaSize) chain.push(o as unknown as TStmt);
  };
  walk(body);
  for (const g of gotos) {
    const there = labels.get(g.name) ?? [];
    if (there.length > g.chain.length || there.some((d, i) => g.chain[i] !== d))
      fail(g.pos, 'cannot jump from this goto statement to its label: it bypasses the declaration of a variable length array');
  }
  return labels;
}

class ProgramLower {
  declare unit: Program;
  declare canon: (s: Sym) => Sym;
  declare opts: LowerOptions;
  declare types: FuncType[];
  declare typeKeys: Map<string, number>;
  declare funcIndex: SymMap<number>;
  declare tableSlot: SymMap<number>;
  declare table: number[];
  declare indirect: boolean;
  declare addr: SymMap<number>;
  /** each static object's size, for its `global.addr` (more than its type's when an initializer fills a flexible array) */
  declare size: SymMap<number>;
  declare strAddr: Map<StrLit, number>;
  /** each string literal's symbol name (`.str.N`) */
  declare strName: Map<StrLit, string>;
  /** the objects whose address an initializer of static data holds (Lowered.addressedInData) */
  declare addressedInData: Set<string>;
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
  /** undefined weak functions: their address is null, and a call traps (a stub) */
  declare nullFuncs: SymSet;
  declare ir: ModuleOf<MidIR>;
  /** the IR function name of each function index */
  declare fnNames: string[];
  constructor(prog: Program, opts: LowerOptions) {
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
    this.size = new SymMap(c);
    this.strAddr = new Map();
    this.strName = new Map();
    this.addressedInData = new Set();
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
    this.nullFuncs = new SymSet(c);
    this.ir = Mid.module() as ModuleOf<MidIR>;
    this.fnNames = [];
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
      if (e.k === 'cplx' && e.helper) reachSym(e.helper);
      if (e.k === 'call' && e.sym && e.f.k === 'decay' && e.f.e.k === 'var') {
        reachSym(e.sym);
        walk(e.args, visitNode);
        return false;
      }
      // a longjmp whose target is not active anywhere unwinds up to an entry point, which reports it with the library's
      // __ctk_longjmp_lost (libc/overlay/src/setjmp.c)
      if (e.k === 'builtin' && e.name === 'longjmp' && !this.lostSym) {
        const lost = this.unit.funcSyms.find(s => s.name === '__ctk_longjmp_lost' && s.linkage === 'external' && s.defined);
        if (lost) reachSym((this.lostSym = this.canon(lost)));
      }
      return true;
    };
    for (const f of this.unit.funcs) if (this.exportName(f.sym) || this.opts.everything) reachSym(f.sym);
    if (this.opts.everything) for (const g of this.unit.globals) if (g.defined) reachSym(g);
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

  /** a call's callee is a function called directly (else the call is a call_indirect); as FuncLower.call decides */
  isDirect(e: TExpr & { k: 'call' }): boolean {
    return !!e.sym && e.f.k === 'decay' && e.f.e.k === 'var' && this.funcIndex.has(e.sym);
  }
  /** the signature a call_indirect of this call checks, as a key (as FuncLower.call computes it) */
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

  /** a C function type's signature in the wasm32 ABI: a struct result is a pointer first, varargs a buffer pointer last */
  sig(ft: CType & { k: 'func' }): { params: ValType[]; results: ValType[] } {
    const m = this.msig(ft);
    const legal = (t: MidType): ValType => (t === 'ptr' ? 'i32' : t);
    return { params: m.params.map(legal), results: m.results.map(legal) };
  }
  /** the same in mid's types (a function's meta.params and results, a call's result type): pointers are ptr */
  msig(ft: CType & { k: 'func' }): { params: MidType[]; results: MidType[] } {
    const params: MidType[] = [];
    if (ft.ret.k === 'struct') params.push('ptr');
    for (const p of ft.params) params.push(wt(p));
    if (ft.variadic) params.push('ptr');
    const results: MidType[] = ft.ret.k === 'void' || ft.ret.k === 'struct' ? [] : [wt(ft.ret)];
    return { params, results };
  }

  run(): Lowered {
    this.reach();
    const defs = new SymMap<TFunc>(this.canon);
    for (const f of this.unit.funcs) defs.set(f.sym, f);
    // imports: reachable functions without a definition
    const imports: { module: string; name: string; type: number }[] = [];
    const names: string[] = [];
    for (const s of this.unit.funcSyms) {
      if (!this.reachedFuncs.has(s) || defs.has(s)) continue;
      // an undefined weak function (wasm-ld): its address is null and a call traps
      if (this.canon(s).attrs.weak && !s.attrs.importModule) {
        this.nullFuncs.add(s);
        continue;
      }
      if (this.opts.allowUndefined === false && !s.attrs.importModule) fail(s.pos, `undefined reference to '${s.name}'`);
      const { params, results } = this.sig(s.type as CType & { k: 'func' });
      this.funcIndex.set(s, imports.length);
      imports.push({ module: s.attrs.importModule ?? 'env', name: s.attrs.importName ?? s.name, type: this.typeIndex(params, results) });
      names.push(s.name);
    }
    const order = this.unit.funcs.filter(f => this.reachedFuncs.has(f.sym));
    for (const s of this.nullFuncs) order.push(trapStub(this.canon(s)));
    order.forEach((f, i) => {
      this.funcIndex.set(f.sym, imports.length + i);
      names.push(f.sym.name);
    });
    // the IR's function names: the C name when no other function has it, else f<index> (as apps/wasm's translator)
    const count = new Map<string, number>();
    for (const n of names) count.set(n, (count.get(n) ?? 0) + 1);
    this.fnNames = names.map((n, i) => (count.get(n) === 1 && !/^f\d+$/.test(n) ? n : `f${i}`));
    // the table: functions whose address is used, in order of index
    for (const s of [...this.tabled].sort((a, b) => this.funcIndex.get(a)! - this.funcIndex.get(b)!)) {
      if (!this.funcIndex.has(s) || this.nullFuncs.has(s)) continue;
      this.tableSlot.set(s, this.table.length + 1);
      this.table.push(this.funcIndex.get(s)!);
    }
    // static data, smallest objects first (equal sizes keep the order strings, initialized globals, zero-initialized
    // ones): addresses below 2048 fit a 12-bit immediate, so on RV32 a scalar there is one `lw` from the memory's base,
    // where after a large array (binary_trees' `arena_top` after its 8 MB `arena`) it is a `lui`, an `add` and the
    // `lw`. C gives distinct objects no order.
    // No object starts where another ends (a byte at least between them): mid's interpreter checks `inbounds` against
    // the objects it knows, and an address one past the end of a known object that is also the start of an unknown
    // one (a string only data points to) would look like a step out of the known one.
    let at = DATA_BASE;
    const place = (size: number, align: number) => {
      at = Math.ceil(at / align) * align;
      const a = at;
      at += size + 1;
      return a;
    };
    const vars = this.unit.globals.filter(g => this.reachedVars.has(g));
    const hasData = (g: Sym) => !!g.init && g.init.some(it => !isZeroInit(it));
    const items: { size: number; align: number; set: (a: number) => void }[] = [];
    for (const s of this.unit.strings)
      if (this.reachedStrs.has(s)) {
        this.strName.set(s, `.str.${this.strName.size}`);
        items.push({ size: s.units.length * s.size, align: s.size, set: a => this.strAddr.set(s, a) });
      }
    for (const pass of [true, false])
      for (const g of vars) {
        if (hasData(g) !== pass) continue;
        if (!g.defined) {
          // a symbol the linker defines, or an undefined weak one (null), or a member checked on its own
          if (LINKER_SYMS.has(g.name) || this.canon(g).attrs.weak || this.opts.everything) continue;
          fail(g.pos, `undefined reference to '${g.name}'`);
        }
        // the object's size, or more when its initializer fills a flexible array member
        let size = sizeOf(g.type, g.pos);
        for (const it of g.init ?? []) size = Math.max(size, it.offset + (it.e.k === 'str' && it.type.k === 'array' && it.type.n === null ? it.e.lit.units.length * it.e.lit.size : sizeOf(it.type)));
        this.size.set(g, size);
        items.push({ size, align: Math.max(alignOf(g.type), g.align, 1), set: a => this.addr.set(g, a) });
      }
    for (const it of items.sort((x, y) => x.size - y.size)) it.set(place(it.size, it.align));
    const dataEnd = at;
    const stackTop = Math.ceil(dataEnd / 16) * 16 + (this.opts.stackSize ?? STACK_SIZE);
    // the heap starts a little above the stack's top, so that the first heap block does not start where the outermost
    // frame's last slot ends (the same reason as the gaps between static objects)
    const heapBase = stackTop + 16;
    const memPages = Math.max(1, Math.ceil(heapBase / 65536));
    const linkerSym: Record<string, number> = {
      __heap_base: heapBase,
      __heap_end: memPages * 65536,
      __data_end: dataEnd,
      __global_base: DATA_BASE,
      __stack_low: stackTop - (this.opts.stackSize ?? STACK_SIZE),
      __stack_high: stackTop,
    };
    for (const g of vars) if (!g.defined) this.addr.set(g, LINKER_SYMS.has(g.name) ? linkerSym[g.name] : 0);
    const bytes = new Uint8Array(dataEnd - DATA_BASE);
    for (const [s, a] of this.strAddr) writeUnits(bytes, a - DATA_BASE, s.units, s.size, s.units.length);
    for (const g of vars) if (g.init) for (const it of g.init) this.writeInit(bytes, this.addr.get(g)! - DATA_BASE, it);
    this.unwindAnalysis(order);

    const fts: FuncType[] = imports.map(i => this.types[i.type]);
    const funcs: number[] = [];
    for (const f of order) {
      const s = this.sig(f.sym.type as CType & { k: 'func' });
      const type = this.typeIndex(s.params, s.results);
      funcs.push(type);
      fts.push(this.types[type]);
    }
    const globals = [
      { type: { type: 'i32' as const, mutable: true }, init: [{ op: 'i32.const' as const, value: stackTop }] },
      { type: { type: 'i32' as const, mutable: false }, init: [{ op: 'i32.const' as const, value: heapBase }] },
      // setjmp/longjmp's state, only in a module that uses them: G_JTOK and the four after it
      ...(this.sjlj ? Array.from({ length: SJLJ_GLOBALS }, () => ({ type: { type: 'i32' as const, mutable: true }, init: [{ op: 'i32.const' as const, value: 0 }] })) : []),
    ];
    const meta: ModuleMeta = {
      fnNames: this.fnNames,
      funcTypes: fts,
      types: this.types,
      imports: imports.length,
      globals: globals.map(g => g.type),
      tables: [],
      stackPointer: G_SP,
    };
    Object.assign(this.ir.meta, meta);
    for (const f of order) new FuncLower(this, f).run();
    const tables = this.table.length || this.indirect ? [{ elem: 'funcref' as const, limits: { min: this.table.length + 1, max: this.table.length + 1 } }] : [];
    meta.tables.push(...tables);

    const exports: WasmModule['exports'] = [
      { name: 'memory', kind: 'memory', index: 0 },
      { name: '__heap_base', kind: 'global', index: G_HEAP_BASE },
    ];
    for (const f of order) {
      const n = this.exportName(f.sym);
      if (n) exports.push({ name: n, kind: 'func', index: this.funcIndex.get(f.sym)! });
    }
    const module: WasmModule = {
      types: this.types,
      imports: imports.map(i => ({ module: i.module, name: i.name, desc: { kind: 'func' as const, type: i.type } })),
      funcs,
      tables,
      mems: [{ limits: { min: memPages } }],
      globals,
      exports,
      start: null,
      elems: this.table.length
        ? [{ type: 'funcref', mode: 'active', table: 0, offset: [{ op: 'i32.const', value: 1 }], init: this.table.map(fi => [{ op: 'ref.func', x: fi }]) }]
        : [],
      dataCount: null,
      codes: [],
      datas: segments(bytes, DATA_BASE).map(d => ({ mode: 'active' as const, memory: 0, offset: [{ op: 'i32.const' as const, value: d.offset }], bytes: d.bytes })),
      names: new Map(names.map((n, i) => [i, n] as const)),
      customs: [],
    };
    return { module, ir: this.ir, features: WASM2, addresses: this.addr, addressedInData: this.addressedInData, tableFunctions: [...this.table], stackTop, dataEnd };
  }

  /** the value of an address constant */
  addrOf(c: ConstVal & { k: 'addr' }, pos: Pos): number {
    if (c.str) {
      this.addressedInData.add(this.strName.get(c.str)!);
      return this.strAddr.get(c.str)! + c.offset;
    }
    const s = c.sym!;
    if (s.kind !== 'func') {
      const k = this.canon(s);
      this.addressedInData.add(`${k.name}.${k.id}`);
    }
    if (s.kind === 'func') {
      if (this.nullFuncs.has(s)) return c.offset;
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
      if (t.size === 4) dv.setUint32(off, f32Bits(v), true);
      else dv.setBigUint64(off, f64Bits(v), true);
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

/** an undefined weak function's stand-in (wasm-ld's `undefined_weak:` stub): a function of its type that traps */
function trapStub(s: Sym): TFunc {
  const ft = s.type as CType & { k: 'func' };
  const pos = s.pos;
  const params: Sym[] = ft.params.map((t, i) => ({
    id: -1 - i, name: `__p${i}`, kind: 'var', type: t, pos, storage: 'param', linkage: 'none', defined: false, init: null,
    addrTaken: t.k === 'struct', align: 0, value: 0n, attrs: s.attrs, tableRef: false, readonly: false, cg: null,
  }));
  const trap: TExpr = { k: 'builtin', name: 'trap', args: [], type: T.void, pos };
  return { sym: s, params, body: { k: 'block', items: [{ k: 'expr', e: trap, pos }], pos }, locals: [], needsCfg: false };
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
/** an lvalue: an SSA variable, or memory at an address value plus a constant offset (a bitfield when `bits`) */
type LV =
  | { k: 'var'; x: number; type: CType }
  | { k: 'mem'; base: Value; offset: number; type: CType; bits: Field['bits'] };

/** where a local lives: an SSA variable, or memory at a base value (the frame, a struct parameter's pointer) + offset */
type Storage = { k: 'var'; x: number } | { k: 'mem'; base: Value; offset: number };

const log2 = (n: number) => (n >= 8 ? 3 : n >= 4 ? 2 : n >= 2 ? 1 : 0);
const isPow2 = (n: number) => n > 0 && (n & (n - 1)) === 0;

class FuncLower {
  declare m: ProgramLower;
  declare f: TFunc;
  declare b: AnyBuilder;
  declare ssa: SsaBuilder;
  /** the type of each SSA variable (the builder reads it when a variable first needs a parameter or a zero) */
  declare vars: MidType[];
  declare storage: Map<Sym, Storage>;
  declare params: Value[];
  declare results: MidType[];
  declare sretPtr: Value | null;
  declare vaPtr: Value | null;
  declare locStack: Pos[];
  // the frame
  /** a slot was made */
  declare frameUsed: boolean;
  /** alloca moved the stack pointer: each return restores it (entrySp) */
  declare frameForced: boolean;
  /** the stack pointer on entry (global.get, before frame.enter), for alloca */
  declare entrySp: Value | null;
  /** the frame (frame.enter); its slots are made in the entry block, before `slotAnchor` */
  declare fp: Value | null;
  declare slotAnchor: Value | null;
  declare frameLeaves: Value[];
  // control flow
  declare jumps: { brk: Block; cont: Block | null; vla: number }[];
  /**
   * the variable length arrays in scope, outermost first: each declaration and the stack pointer before it. A block or
   * statement expression gives the stack back to that value where it ends, and so does break, continue or goto when it
   * leaves the declaration's scope (vlaScopes)
   */
  declare vla: { decl: TStmt; sp: Value }[];
  /** per label, the declarations of variable length arrays in scope there (vlaScopes) */
  declare labelVla: Map<string, TStmt[]>;
  declare labels: Map<string, Block>;
  declare caseBlocks: Map<number, Block>;
  /** blocks whose predecessors are known only at the end of the function: labels, setjmp sites */
  declare lateSeal: Block[];
  // setjmp and longjmp
  /** the unwinding pad, where calls that may unwind branch to when they return unwinding; made when first needed */
  declare pad: Block | null;
  /** the function has a setjmp: its pad lands at the setjmp sites */
  declare sj: boolean;
  /** the activation's token (setjmp) */
  declare tok: Value | null;
  /** the setjmp of the statement being lowered, and its value (its site block's parameter) */
  declare sjSite: TExpr | null;
  declare sjValue: Value | null;
  /** each setjmp site: the block where its statement continues (its index is the site number in the jmp_buf) */
  declare sjSites: Block[];
  /** commas whose left operand was lowered before their statement's setjmp (sjSplit): lowering them gives the right */
  declare sjCommas: Set<TExpr>;

  constructor(m: ProgramLower, f: TFunc) {
    this.m = m;
    this.f = f;
    this.vars = [];
    this.storage = new Map();
    this.params = [];
    this.results = [];
    this.sretPtr = null;
    this.vaPtr = null;
    this.locStack = [];
    this.frameUsed = false;
    this.frameForced = false;
    this.entrySp = null;
    this.fp = null;
    this.slotAnchor = null;
    this.frameLeaves = [];
    this.jumps = [];
    this.vla = [];
    // only a function with a variable length array has scopes to check
    this.labelVla = f.locals.some(s => runtimeSized(s.type)) ? vlaScopes(f.body) : new Map();
    this.labels = new Map();
    this.caseBlocks = new Map();
    this.lateSeal = [];
    this.pad = null;
    this.sj = m.sjFuncs.has(f.sym);
    this.tok = null;
    this.sjSite = null;
    this.sjValue = null;
    this.sjSites = [];
    this.sjCommas = new Set();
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
  op(name: string, ...args: Value[]): Value {
    // mid's i32 ops take no ptr: a pointer used as a number (compared, masked, subtracted) is converted first
    if (name.startsWith('i32.')) args = args.map(a => this.toInt(a));
    return this.b[name](...args);
  }
  /** an integer op with facts (nsw, exact) */
  opf(name: string, facts: Record<string, boolean>, ...args: Value[]): Value {
    if (name.startsWith('i32.')) args = args.map(a => this.toInt(a));
    const f = Object.fromEntries(Object.entries(facts).filter(([, v]) => v));
    return Object.keys(f).length ? this.b[name](...args, f) : this.b[name](...args);
  }
  /** whether arithmetic in type t gets `nsw`: signed integer arithmetic, unless -fwrapv */
  nsw(t: CType): boolean {
    return !this.m.opts.wrapv && isInteger(t) && intOf(t).signed && !(t.k === 'int' && t.kind === 'bool');
  }
  /** a pointer as a number */
  toInt(v: Value): Value {
    return v.type === 'ptr' ? this.b['ptr.toint'](v) : v;
  }
  /** a number as a pointer */
  toPtr(v: Value): Value {
    return v.type === 'ptr' ? v : this.b['ptr.fromint'](v);
  }
  /** v as a value of mid type t, where the two differ only as ptr and i32 */
  coerce(v: Value, t: MidType): Value {
    if (t === 'ptr') return this.toPtr(v);
    return t === 'i32' ? this.toInt(v) : v;
  }
  /** pointer arithmetic: p + off (an i32), in the object p points into unless `free` (or -fwrapv-pointer) */
  ptrAdd(p: Value, off: Value, free = false): Value {
    return free || this.m.opts.wrapvPointer ? this.b['ptr.add'](this.toPtr(p), off) : this.b['ptr.add'](this.toPtr(p), off, { inbounds: true });
  }
  /** the address of a static object (or a symbol the linker defines, which is no object) */
  staticAddr(s: Sym): Value {
    const a = this.m.addr.get(s);
    if (a === undefined) return fail(s.pos, `internal: no address for '${s.name}'`);
    const size = this.m.size.get(s);
    if (size === undefined) return this.toPtr(this.i32(a));
    const c = this.m.canon(s);
    return this.b['global.addr']({ sym: `${c.name}.${c.id}`, addr: a, size });
  }
  /** the address of a string literal */
  strAddr(lit: StrLit): Value {
    return this.b['global.addr']({ sym: this.m.strName.get(lit)!, addr: this.m.strAddr.get(lit)!, size: lit.units.length * lit.size });
  }
  i32(v: number): Value {
    return this.b['i32.const'](v | 0);
  }
  i64(v: bigint): Value {
    return this.b['i64.const'](BigInt.asIntN(64, v));
  }
  floatConst(v: number, w: string): Value {
    return w === 'f32' ? this.b['f32.const'](f32Bits(v)) : this.b['f64.const'](f64Bits(v));
  }
  /** the zero of a mid type */
  zero(t: MidType): Value {
    if (t === 'ptr') return this.toPtr(this.i32(0));
    return t === 'i32' ? this.i32(0) : t === 'i64' ? this.i64(0n) : this.floatConst(0, t);
  }
  globalGet(g: number): Value {
    return this.b['global.get']({ global: g, ty: 'i32' });
  }
  globalSet(g: number, v: Value): void {
    this.b['global.set'](v, { global: g });
  }
  /** a value held across lowering that may have sealed blocks: what it stands for now (SsaBuilder.resolve) */
  r(v: Value): Value {
    return this.ssa.resolve(v);
  }

  // ------------------------------------------------------------------ variables and the frame
  newVar(t: MidType): number {
    const x = this.ssa.addVar(t);
    this.vars[x] = t;
    return x;
  }
  readVar(x: number): Value {
    return this.ssa.readVar(x, this.b.current);
  }
  writeVar(x: number, v: Value): void {
    this.ssa.writeVar(x, this.b.current, this.coerce(v, this.vars[x]));
  }
  /** emit into the entry block (before its terminator, if it has one), then go back to the current block */
  inEntry<R>(g: () => R): R {
    const b = this.b;
    const here = b.current as Block;
    const entry = this.ssa.entry;
    if (here === entry) return g();
    const term = entry.terminator;
    if (term) b.before(term);
    else b.at(entry);
    try {
      return g();
    } finally {
      b.at(here);
    }
  }
  /** a slot of the frame (a stack.slot, made in the entry block: once per call): its base value and offset */
  slot(size: number, align: number): { base: Value; offset: number } {
    this.frameUsed = true;
    const b = this.b;
    const here = b.current as Block;
    b.before(this.slotAnchor!);
    try {
      return { base: b['stack.slot'](this.fp!, { size, align: Math.max(align, 1) }), offset: 0 };
    } finally {
      b.at(here);
    }
  }
  /** give the frame back (before a return) */
  leaveFrame(): void {
    this.frameLeaves.push(this.b['frame.leave'](this.fp!));
  }
  /**
   * the frame, now that every slot is known: a function without slots loses it; one with alloca restores the stack
   * pointer before each return (legalizeMid restores it only for a frame with slots)
   */
  finishFrame(): void {
    this.slotAnchor!.erase();
    if (this.frameForced)
      for (const l of this.frameLeaves) {
        if (l.erased) continue;
        this.b.before(l);
        this.globalSet(G_SP, this.entrySp!);
      }
    else this.entrySp!.erase();
    if (!this.frameUsed) {
      for (const v of this.frameLeaves) if (!v.erased) v.erase();
      this.fp!.erase();
    }
  }

  // ------------------------------------------------------------------ blocks and edges
  /** the current block can take more code: it has no terminator, and something may reach it */
  get open(): boolean {
    const cur = this.b.current as Block;
    if (cur.terminator) return false;
    return cur === this.ssa.entry || !this.ssa.sealed.has(cur) || this.ssa.incoming.get(cur)!.length > 0;
  }
  /** a block to emit into: the current one, or after a jump (or code nothing reaches) a new one nothing reaches */
  ensureOpen(): void {
    if (!(this.b.current as Block).terminator) return;
    const d = this.ssa.newBlock('dead');
    this.ssa.seal(d);
    this.b.at(d);
  }
  block(name: string, params: MidType[] = []): Block {
    return this.ssa.newBlock(name, params);
  }
  jump(to: Block, ...args: Value[]): void {
    this.b.jump(to.to(...args));
    this.ssa.edgesOut();
  }
  br(c: Value, t: Block, f: Block): void {
    this.b.br(c, t.to(), f.to());
    this.ssa.edgesOut();
  }
  /** continue in `blk`: the current block, if it is open, falls through to it */
  enter(blk: Block): void {
    if (this.open) this.jump(blk);
    this.b.at(blk);
  }
  /** continue in a block whose predecessors are all known */
  enterSealed(blk: Block): void {
    this.enter(blk);
    this.ssa.seal(blk);
  }
  ret(v: Value | null): void {
    this.leaveFrame();
    if (v) this.b.ret(v);
    else this.b.ret();
  }
  /** the end of a block or statement expression: the variable length arrays declared in it give their stack back */
  endVlaScope(mark: number): void {
    if (this.vla.length === mark) return;
    if (this.open) this.globalSet(G_SP, this.vla[mark].sp);
    this.vla.length = mark;
  }
  labelBlock(name: string): Block {
    let blk = this.labels.get(name);
    if (!blk) {
      this.labels.set(name, (blk = this.block(`L_${name.replace(/[^A-Za-z0-9_]/g, '_')}`)));
      this.lateSeal.push(blk);
    }
    return blk;
  }

  // ------------------------------------------------------------------ the function
  run(): void {
    const f = this.f;
    const m = this.m;
    const index = m.funcIndex.get(f.sym)!;
    const ft = f.sym.type as CType & { k: 'func' };
    const sig = m.msig(ft);
    this.results = sig.results;
    const name = m.fnNames[index];
    const fn = m.ir.fn(name, sig.params.map(() => null), (b: AnyBuilder, ...ps: Value[]) => {
      const fnv = (b.current as Block).fn;
      fnv.meta.index = index;
      fnv.meta.params = sig.params;
      fnv.meta.results = sig.results;
      fnv.meta.locals = [];
      if (f.sym.attrs.noinline) fnv.meta.noinline = true;
      // a restrict pointer parameter: noalias
      const first = ft.ret.k === 'struct' ? 1 : 0;
      const facts: (ParamFacts | undefined)[] = sig.params.map(() => undefined);
      f.params.forEach((p, i) => {
        if (p.type.k === 'ptr' && p.type.restrict) facts[first + i] = { noalias: true };
      });
      if (facts.some(x => x)) fnv.meta.paramFacts = facts;
      this.b = b;
      this.params = ps;
      this.ssa = new SsaBuilder(b, []);
      this.body();
    });
    void fn;
  }

  body(): void {
    const f = this.f;
    const b = this.b;
    const ft = f.sym.type as CType & { k: 'func' };
    this.loc(f.sym.pos);
    // the frame, whose slots are made in the entry block before slotAnchor as they are needed (finishFrame)
    this.entrySp = this.globalGet(G_SP);
    this.fp = b['frame.enter']();
    this.slotAnchor = this.i32(0);
    // parameters: SSA variables, or copied into the frame when their address is taken; struct parameters are pointers
    let pi = 0;
    if (ft.ret.k === 'struct') this.sretPtr = this.params[pi++];
    if (ft.variadic) this.vaPtr = this.params[this.params.length - 1];
    for (const p of f.params) {
      const v = this.params[pi++];
      if (p.type.k === 'struct') this.storage.set(p, { k: 'mem', base: v, offset: 0 });
      else if (inFrame(p)) {
        const s = this.slot(sizeOf(p.type), alignOf(p.type));
        this.storage.set(p, { k: 'mem', ...s });
        this.storeNode(p.type, s.base, s.offset, v);
      } else {
        const x = this.newVar(wt(p.type));
        this.writeVar(x, v);
        this.storage.set(p, { k: 'var', x });
      }
    }
    for (const s of f.locals) {
      // a variable length array: a variable holds its address, set where its declaration allocates it (decl)
      if (runtimeSized(s.type)) {
        this.storage.set(s, { k: 'var', x: this.newVar('ptr') });
        this.frameForced = true;
      } else if (inFrame(s)) this.storage.set(s, { k: 'mem', ...this.slot(sizeOf(s.type, s.pos), Math.max(alignOf(s.type), s.align, 1)) });
      else this.storage.set(s, { k: 'var', x: this.newVar(wt(s.type)) });
    }
    if (this.sj) {
      // the activation's token, a number no other activation has had (so a jmp_buf of a returned activation never
      // matches a live one): ++$jctr
      this.tok = this.op('i32.add', this.globalGet(G_JCTR), this.i32(1));
      this.globalSet(G_JCTR, this.tok);
    }
    this.stmt(f.body);
    this.loc(f.body.pos);
    // falling off the end returns (with 0 when the function owes a value: C11 6.9.1p12 makes that undefined only when
    // the caller uses the value)
    if (this.open) this.ret(this.results.length ? this.zero(this.results[0]) : null);
    if (this.pad) this.lowerPad();
    for (const blk of this.lateSeal) this.ssa.seal(blk);
    this.orderBlocks();
    this.finishFrame();
    this.straighten();
  }

  /**
   * A block that jumps to a block it alone reaches becomes one block with it: a loop's body and its `cont` block (the
   * step and the test), an inner loop's exit and the outer loop's `cont`, a call's unwind test and what follows. A loop
   * without `continue` is then one block, as Wasm's translation makes it, which mid's loop passes take (unroll.ts and
   * vectorize.ts: counted loops of one block). The jump's values replace the second block's parameters. Reverse
   * postorder stays: the merged block takes the place of the first.
   */
  straighten(): void {
    const fn = this.ssa.entry.fn;
    const incoming = new Map<Block, number>();
    for (const blk of fn.blocks as Block[])
      for (const e of (blk.terminator?.edges ?? []) as { block: Block }[]) incoming.set(e.block, (incoming.get(e.block) ?? 0) + 1);
    const gone: Block[] = [];
    for (const blk of fn.blocks as Block[]) {
      if (gone.includes(blk)) continue;
      for (;;) {
        const t = blk.terminator as Value | null;
        if (!t || t.kind !== 'jump') break;
        const { block: next, args } = (t.edges as { block: Block; args: Value[] }[])[0];
        if (next === blk || next === fn.entry || incoming.get(next) !== 1) break;
        const passed = [...args];
        t.erase();
        (next.params as Value[]).forEach((p, i) => p.replaceWith(passed[i]));
        for (const v of next.values() as Value[]) v.moveTo(blk);
        gone.push(next);
      }
    }
    if (gone.length) fn.removeBlocks(gone);
  }

  /**
   * the blocks nothing reaches (code after a jump, an arm a constant condition never takes) go, and the others are put
   * in reverse postorder: every block after its dominators, as passes that copy a function block by block (the
   * inliner) and the backends' layout expect; blocks are made in the order the lowering needs them, not in that one
   */
  orderBlocks(): void {
    const fn = this.ssa.entry.fn;
    const seen = new Set<Block>([this.ssa.entry]);
    const post: Block[] = [];
    const stack: [Block, Block[], number][] = [[this.ssa.entry, this.ssa.entry.succs as Block[], 0]];
    while (stack.length) {
      const top = stack[stack.length - 1];
      if (top[2] < top[1].length) {
        const s = top[1][top[2]++];
        if (!seen.has(s)) {
          seen.add(s);
          stack.push([s, s.succs as Block[], 0]);
        }
      } else {
        post.push(top[0]);
        stack.pop();
      }
    }
    const dead = (fn.blocks as Block[]).filter(blk => !seen.has(blk));
    if (dead.length) fn.removeBlocks(dead);
    fn.orderBlocks(post.reverse());
  }

  // ------------------------------------------------------------------ setjmp and longjmp
  /** the unwinding pad (lowered at the end: lowerPad) */
  padBlock(): Block {
    if (!this.pad) this.pad = this.block('unwind');
    return this.pad;
  }

  /** after a call that may unwind: leave for the pad when an unwinding is under way */
  unwindTest(): void {
    const cont = this.block('cont');
    this.br(this.globalGet(G_JTOK), this.padBlock(), cont);
    this.b.at(cont);
    this.ssa.seal(cont);
  }

  /**
   * the pad: every call that may unwind branches here when it returns unwinding. In a function without setjmp it
   * returns (unwindAction); in one with setjmp an unwinding to this activation lands at its site (the setjmp's value,
   * the stack pointer of the setjmp's time, the unwinding over), any other one leaves.
   */
  lowerPad(): void {
    const b = this.b;
    const pad = this.pad!;
    this.ssa.seal(pad);
    b.at(pad);
    b.loc(null);
    if (!this.sj || !this.sjSites.length) {
      this.unwindAction();
      return;
    }
    const land = this.block('land'),
      leave = this.block('leave');
    this.br(this.op('i32.eq', this.globalGet(G_JTOK), this.tok!), land, leave);
    this.b.at(leave);
    this.ssa.seal(leave);
    this.unwindAction();
    this.b.at(land);
    this.ssa.seal(land);
    const jv = this.globalGet(G_JVAL);
    this.globalSet(G_SP, this.globalGet(G_JSP));
    this.globalSet(G_JTOK, this.i32(0));
    const site = this.globalGet(G_JSITE);
    const trap = this.block('badsite');
    b.switch(site, this.sjSites.map((s, k) => [k, s.to(jv)]), trap.to());
    this.ssa.edgesOut();
    b.at(trap);
    this.ssa.seal(trap);
    b.unreachable();
  }

  /**
   * what the pad does when the unwinding is not for this activation: return (any value: the caller does not use it, it
   * tests the flag and leaves too), giving the frame back. An entry point has no caller to return to: the longjmp's
   * target is not active (its function has returned, or the jmp_buf was never set), which the library reports.
   */
  unwindAction(): void {
    const b = this.b;
    if (!this.m.entries.has(this.f.sym)) {
      this.ret(this.results.length ? this.zero(this.results[0]) : null);
      return;
    }
    this.globalSet(G_JTOK, this.i32(0));
    const lost = this.m.lostSym ? this.m.funcIndex.get(this.m.lostSym) : undefined;
    if (lost !== undefined) b.call({ func: lost, ty: '' });
    b.unreachable();
  }

  /**
   * a statement-level expression (or initializer list) about to be lowered: if it has a setjmp, the setjmp's work
   * (store the activation's token, the site and the stack pointer in the jmp_buf) ends the current block, and the rest
   * of the statement continues in the site's block, whose parameter is the setjmp's value: 0 from here, the longjmp's
   * value from the pad
   */
  sjSplit(x: unknown): void {
    if (!this.sj || !x) return;
    const commas: TExpr[] = [];
    const site = findSetjmp(x, commas);
    if (!site) return;
    this.ensureOpen();
    // `(e, setjmp(env))`: e is evaluated before the setjmp, so it runs once, before the split; a longjmp lands after it
    // (MicroPython's nlr_push is `(nlr_push_tail(buf), setjmp(buf->jmpbuf))`, CTK-024)
    for (const c of commas) {
      this.genVoid((c as TExpr & { k: 'comma' }).l);
      this.sjCommas.add(c);
      this.ensureOpen();
    }
    this.at(site.pos, () => {
      const env = this.gen(site.args[0]);
      const k = this.sjSites.length;
      const blk = this.block('setjmp', ['i32']);
      this.sjSites.push(blk);
      this.lateSeal.push(blk);
      this.b['i32.store'](env, this.tok!, { offset: JB_TOKEN, align: 2 });
      this.b['i32.store'](env, this.i32(k), { offset: JB_SITE, align: 2 });
      this.b['i32.store'](env, this.globalGet(G_SP), { offset: JB_SP, align: 2 });
      this.jump(blk, this.i32(0));
      this.b.at(blk);
      this.sjValue = blk.params[0] as Value;
    });
    this.sjSite = site;
  }

  /** __builtin_longjmp(env, v): the target and the value into the globals, then unwind (to this function's pad) */
  longjmp(e: TExpr & { k: 'builtin' }): void {
    const env = this.gen(e.args[0]);
    const v = this.gen(e.args[1]);
    const word = (off: number) => this.b['i32.load'](this.r(env), { offset: off, align: 2 });
    this.globalSet(G_JSITE, word(JB_SITE));
    this.globalSet(G_JSP, word(JB_SP));
    // longjmp(env, 0) makes setjmp return 1 (C11 7.13.2.1p4)
    this.globalSet(G_JVAL, this.b.select(this.r(v), this.i32(1), this.r(v)));
    // a jmp_buf no setjmp has filled (token 0) gets a token no activation has: the unwinding reaches the entry point
    const t = word(JB_TOKEN);
    this.globalSet(G_JTOK, this.b.select(t, this.i32(-1), t));
    this.jump(this.padBlock());
  }

  // ------------------------------------------------------------------ lvalues
  lvalue(e: TExpr): LV {
    return this.at(e.pos, () => this.lvalue_(e));
  }
  lvalue_(e: TExpr): LV {
    switch (e.k) {
      case 'var': {
        const s = e.sym;
        if (s.storage === 'global' || s.kind === 'func') return { k: 'mem', base: this.staticAddr(s), offset: 0, type: e.type, bits: null };
        const st = this.storage.get(s);
        if (!st) return fail(e.pos, `internal: no storage for '${s.name}'`);
        if (st.k === 'var' && s.type.k === 'array') return { k: 'mem', base: this.readVar(st.x), offset: 0, type: e.type, bits: null };
        if (st.k === 'var') return { k: 'var', x: st.x, type: e.type };
        return { k: 'mem', base: st.base, offset: st.offset, type: e.type, bits: null };
      }
      case 'str':
        return { k: 'mem', base: this.strAddr(e.lit), offset: 0, type: e.type, bits: null };
      case 'deref': {
        const { base, offset } = this.address(e.e);
        return { k: 'mem', base, offset, type: e.type, bits: null };
      }
      case 'member': {
        const lv = this.lvalue(e.e);
        if (lv.k !== 'mem') return fail(e.pos, 'internal: member of a non-memory lvalue');
        // (the member's type is volatile when the struct is: sema qualifies it)
        return { ...lv, offset: lv.offset + e.offset, type: e.type, bits: e.field.bits };
      }
      case 'compound': {
        const s = e.sym;
        let st = this.storage.get(s);
        if (!st) this.storage.set(s, (st = { k: 'mem', ...this.slot(sizeOf(s.type), alignOf(s.type)) }));
        const m = st as Storage & { k: 'mem' };
        this.initObject(s.type, m.base, m.offset, e.init);
        return { k: 'mem', base: m.base, offset: m.offset, type: e.type, bits: null };
      }
      default:
        return fail(e.pos, `internal: not an lvalue (${e.k})`);
    }
  }

  /** an address as a base value plus a non-negative constant offset (pointer + constant folds into the offset) */
  address(p: TExpr): { base: Value; offset: number } {
    if (p.k === 'ptradd' && !p.neg && p.i.k === 'int' && !p.vsize) {
      const d = Number(p.i.value) * p.size;
      if (d >= 0 && d < 0x80000000) {
        const r = this.address(p.p);
        return { base: r.base, offset: r.offset + d };
      }
    }
    if ((p.k === 'decay' || p.k === 'addr') && !(p.e.k === 'var' && p.e.sym.kind === 'func')) {
      const lv = this.lvalue(p.e);
      if (lv.k !== 'mem' || lv.bits) return fail(p.pos, 'internal: the address of an object not in memory');
      return { base: lv.base, offset: lv.offset };
    }
    return { base: this.gen(p), offset: 0 };
  }

  load(lv: LV): Value {
    if (lv.k === 'var') return this.readVar(lv.x);
    const t = lv.type;
    if (t.k === 'struct' || t.k === 'array' || t.k === 'func') return this.addrOf(lv);
    if (lv.bits) return this.loadBits(lv);
    return this.loadNode(t, lv.base, lv.offset);
  }

  /** the address an lvalue in memory designates (a member's or an element's is in its object: inbounds) */
  /**
   * complex arithmetic (sema's `cplx` nodes). A complex value is, as a struct's, the address of its two parts in
   * memory; a result is written into a slot of the frame. A product or quotient of two complex operands calls the
   * runtime's Annex G helper (its result through an sret pointer, as any function returning a complex)
   */
  cplx(e: TExpr & { k: 'cplx' }): Value {
    const b = this.b;
    /** an operand's parts: a complex one's from its address, or a real one (of the parts' type) and no imaginary part */
    const parts = (x: TExpr, pt: CType): [Value, Value | null] => {
      if (!isComplex(x.type)) return [this.r(this.gen(x)), null];
      const a = this.r(this.gen(x));
      return [this.loadNode(pt, a, 0), this.loadNode(pt, a, sizeOf(pt))];
    };
    const result = (pt: CType, re: Value, im: Value): Value => {
      const size = sizeOf(pt);
      const s = this.slot(2 * size, alignOf(pt));
      this.storeNode(pt, s.base, s.offset, re);
      this.storeNode(pt, s.base, s.offset + size, im);
      return this.addrOf({ k: 'mem', ...s, type: e.type, bits: null });
    };
    const a0 = e.args[0];
    if (e.op === 'make') {
      const pt = complexPart(e.type);
      return result(pt, this.r(this.gen(a0)), this.r(this.gen(e.args[1])));
    }
    const pa = isComplex(a0.type) ? complexPart(a0.type) : a0.type;
    const w = wt(pa);
    if (e.op === 'real' || e.op === 'imag') {
      const [re, im] = parts(a0, pa);
      return e.op === 'real' ? re : im!;
    }
    if (e.op === 'conv') {
      const to = complexPart(e.type);
      const [re, im] = parts(a0, pa);
      const tw = wt(to);
      const cv = (v: Value) => (tw === w ? v : this.op(tw === 'f64' ? 'f64.promote_f32' : 'f32.demote_f64', v));
      return result(to, cv(re), cv(im!));
    }
    if (e.op === 'neg' || e.op === 'conj') {
      const [re, im] = parts(a0, pa);
      return result(pa, e.op === 'neg' ? this.op(`${w}.neg`, re) : re, this.op(`${w}.neg`, im!));
    }
    const pt = complexPart(isComplex(a0.type) ? a0.type : e.args[1].type);
    const pw = wt(pt);
    const [ar, ai] = parts(a0, pt);
    const [br, bi] = parts(e.args[1], pt);
    switch (e.op) {
      case 'eq':
      case 'ne': {
        const zero = () => this.floatConst(0, pw);
        const r = this.op(`${pw}.${e.op}`, ar, br);
        const i = this.op(`${pw}.${e.op}`, ai ?? zero(), bi ?? zero());
        return this.op(e.op === 'eq' ? 'i32.and' : 'i32.or', r, i);
      }
      case 'add':
      case 'sub': {
        const op = `${pw}.${e.op}`;
        const im = ai && bi ? this.op(op, ai, bi) : ai ? ai : e.op === 'add' ? bi! : this.op(`${pw}.neg`, bi!);
        return result(pt, this.op(op, ar, br), im);
      }
      case 'mul':
      case 'div': {
        if (!ai || !bi) {
          // a real factor or divisor scales both parts
          if (e.op === 'mul' && !ai) return result(pt, this.op(`${pw}.mul`, ar, br), this.op(`${pw}.mul`, ar, bi!));
          if (!bi) return result(pt, this.op(`${pw}.${e.op}`, ar, br), this.op(`${pw}.${e.op}`, ai!, br));
        }
        const h = e.helper!;
        const ht = h.type as CType & { k: 'func' };
        const size = sizeOf(ht.ret);
        const s = this.slot(size, alignOf(ht.ret));
        const sret = this.addrOf({ k: 'mem', ...s, type: ht.ret, bits: null });
        const hp = complexPart(ht.ret);
        const cv = (v: Value) => (wt(hp) === pw ? v : this.op(wt(hp) === 'f64' ? 'f64.promote_f32' : 'f32.demote_f64', v));
        b.call(this.r(sret), cv(ar), cv(ai!), cv(br), cv(bi!), { func: this.m.funcIndex.get(h)!, ty: '' });
        if (wt(hp) === pw) return sret;
        const re = this.op(pw === 'f64' ? 'f64.promote_f32' : 'f32.demote_f64', this.loadNode(hp, sret, 0));
        const im = this.op(pw === 'f64' ? 'f64.promote_f32' : 'f32.demote_f64', this.loadNode(hp, sret, sizeOf(hp)));
        return result(pt, re, im);
      }
    }
    return fail(e.pos, `internal: complex operation ${e.op}`);
  }

  addrOf(lv: LV & { k: 'mem' }): Value {
    const base = this.toPtr(this.r(lv.base));
    if (!lv.offset) return base;
    return this.ptrAdd(base, this.i32(lv.offset));
  }

  /** a load or store's facts: volatile for a volatile object */
  access(t: CType, offset: number, align: number): Record<string, unknown> {
    return isVolatile(t) ? { offset, align, volatile: true } : { offset, align };
  }

  loadNode(t: CType, base: Value, offset: number): Value {
    const it = t.k === 'enum' ? t.e.base : t;
    let op: string;
    if (it.k === 'int') {
      if (it.size === 1) op = it.signed ? 'i32.load8_s' : 'i32.load8_u';
      else if (it.size === 2) op = it.signed ? 'i32.load16_s' : 'i32.load16_u';
      else if (it.size === 4) op = 'i32.load';
      else op = 'i64.load';
    } else if (it.k === 'float') op = it.size === 4 ? 'f32.load' : 'f64.load';
    else op = 'i32.load';
    const v = this.b[op](this.r(base), this.access(t, offset, log2(sizeOf(it))));
    // a pointer comes from memory as the i32 it is there
    return it.k === 'ptr' ? this.toPtr(v) : v;
  }

  storeNode(t: CType, base: Value, offset: number, v: Value): void {
    const it = t.k === 'enum' ? t.e.base : t;
    let op: string;
    if (it.k === 'int') op = it.size === 1 ? 'i32.store8' : it.size === 2 ? 'i32.store16' : it.size === 4 ? 'i32.store' : 'i64.store';
    else if (it.k === 'float') op = it.size === 4 ? 'f32.store' : 'f64.store';
    else op = 'i32.store';
    this.b[op](this.r(base), this.toInt(this.r(v)), this.access(t, offset, log2(sizeOf(it))));
  }

  /** the storage unit of a bitfield of type t: its load op and width in bits; `bytes` when it is not the type's size */
  unit(t: CType, bytes?: number): { ld: string; st: string; w: 32 | 64; size: number } {
    const size = bytes ?? sizeOf(t);
    if (size === 8) return { ld: 'i64.load', st: 'i64.store', w: 64, size };
    return { ld: size === 1 ? 'i32.load8_u' : size === 2 ? 'i32.load16_u' : 'i32.load', st: size === 1 ? 'i32.store8' : size === 2 ? 'i32.store16' : 'i32.store', w: 32, size };
  }

  loadBits(lv: LV & { k: 'mem' }): Value {
    const { width, shift, size } = lv.bits!;
    const u = this.unit(lv.type, size);
    const signed = intOf(lv.type).signed;
    const raw = this.b[u.ld](this.r(lv.base), this.access(lv.type, lv.offset, log2(u.size)));
    if (u.w === 64) {
      const k = (n: number) => this.i64(BigInt(n));
      const x = signed
        ? this.op('i64.shr_s', this.op('i64.shl', raw, k(64 - shift - width)), k(64 - width))
        : this.op('i64.and', this.op('i64.shr_u', raw, k(shift)), this.i64((1n << BigInt(width)) - 1n));
      return sizeOf(lv.type) === 8 ? x : this.op('i32.wrap_i64', x); // a packed field of a narrower type in a wider unit
    }
    if (signed) return this.op('i32.shr_s', this.op('i32.shl', raw, this.i32(32 - shift - width)), this.i32(32 - width));
    const sh = shift ? this.op('i32.shr_u', raw, this.i32(shift)) : raw;
    return width === 32 ? sh : this.op('i32.and', sh, this.i32((1 << width) - 1));
  }

  /**
   * store v into a bitfield (read-modify-write). The storage unit is read after v is evaluated: v may change another
   * field of the same unit (`s.a = f()` where f sets s.b), and C sequences the store after the right operand, so a unit
   * read before v would write the other field's old value back.
   */
  storeBits(lv: LV & { k: 'mem' }, v0: Value): void {
    let v = this.r(v0);
    const { width, shift, size } = lv.bits!;
    const u = this.unit(lv.type, size);
    const old = this.b[u.ld](this.r(lv.base), this.access(lv.type, lv.offset, log2(u.size)));
    let nv: Value;
    if (u.w === 64) {
      if (sizeOf(lv.type) !== 8) v = this.op('i64.extend_i32_u', v); // a packed field of a narrower type in a wider unit
      const mask = (1n << BigInt(width)) - 1n;
      nv = this.op('i64.or', this.op('i64.and', old, this.i64(~(mask << BigInt(shift)))), this.op('i64.shl', this.op('i64.and', v, this.i64(mask)), this.i64(BigInt(shift))));
    } else {
      const mask = width === 32 ? -1 : (1 << width) - 1;
      const field = this.op('i32.and', v, this.i32(mask));
      nv = this.op('i32.or', this.op('i32.and', old, this.i32(~(mask << shift))), shift ? this.op('i32.shl', field, this.i32(shift)) : field);
    }
    this.b[u.st](this.r(lv.base), nv, this.access(lv.type, lv.offset, log2(u.size)));
  }

  /** the value a bitfield holds after storing v into it (truncated and, if signed, sign-extended) */
  bitsValue(lv: LV & { k: 'mem' }, v: Value): Value {
    const { width } = lv.bits!;
    const signed = intOf(lv.type).signed;
    if (sizeOf(lv.type) === 8) {
      const k = (n: number) => this.i64(BigInt(n));
      return signed ? this.op('i64.shr_s', this.op('i64.shl', v, k(64 - width)), k(64 - width)) : this.op('i64.and', v, this.i64((1n << BigInt(width)) - 1n));
    }
    if (width === 32) return v;
    return signed ? this.op('i32.shr_s', this.op('i32.shl', v, this.i32(32 - width)), this.i32(32 - width)) : this.op('i32.and', v, this.i32((1 << width) - 1));
  }

  /** store v (a value of lv's type) into lv */
  store(lv: LV, v: Value): void {
    if (lv.k === 'var') return this.writeVar(lv.x, this.r(v));
    if (lv.bits) return this.storeBits(lv, v);
    if (lv.type.k === 'struct' || lv.type.k === 'array') return this.copy(this.addrOf(lv), v, sizeOf(lv.type));
    this.storeNode(lv.type, lv.base, lv.offset, v);
  }

  copy(dst: Value, src: Value, size: number): void {
    this.b['memory.copy'](this.r(dst), this.r(src), this.i32(size));
  }

  // ------------------------------------------------------------------ conversions
  convert(n: Value, from: CType, to: CType): Value {
    if (to.k === 'void') return n;
    // pointers: to and from a number of pointer width (unsigned long), and between pointers nothing at all
    const fromAddr = from.k === 'ptr' || from.k === 'array' || from.k === 'func';
    if (to.k === 'ptr') return this.toPtr(fromAddr || from.k === 'struct' ? n : this.convert(n, from, T.ulong));
    if (fromAddr) return this.convert(this.toInt(n), T.ulong, to);
    const f = from.k === 'enum' ? from.e.base : from;
    const t = to.k === 'enum' ? to.e.base : to;
    if (f.k === 'struct' || t.k === 'struct') return n;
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

  toBool(n: Value, f: CType): Value {
    const w = wt(f);
    if (w === 'i32' || w === 'ptr') return this.op('i32.ne', n, this.i32(0));
    if (w === 'i64') return this.op('i64.ne', n, this.i64(0n));
    if (w === 'f32') return this.op('f32.ne', n, this.b['f32.const'](0));
    return this.op('f64.ne', n, this.b['f64.const'](0n));
  }

  /** a condition: an i32 that is nonzero for true */
  cond(e: TExpr): Value {
    return this.at(e.pos, () => {
      if (e.k === 'not') return this.op('i32.eqz', this.cond(e.e));
      const n = this.gen(e);
      if (wt(e.type) === 'i32') return n;
      return this.toBool(n, e.type);
    });
  }

  /** branch on a condition: to t when it holds, else to f (`&&`, `||` and `!` as jumps, constants folded) */
  condBranch(e: TExpr, t: Block, f: Block): void {
    this.at(e.pos, () => {
      this.ensureOpen();
      const c = constValue(e);
      if (c && c.k === 'int') return this.jump(c.v !== 0n ? t : f);
      if (e.k === 'not') return this.condBranch(e.e, f, t);
      if (e.k === 'logic') {
        const mid = this.block(e.op === '&&' ? 'and' : 'or');
        if (e.op === '&&') this.condBranch(e.l, mid, f);
        else this.condBranch(e.l, t, mid);
        this.ssa.seal(mid);
        this.b.at(mid);
        return this.condBranch(e.r, t, f);
      }
      const v = this.cond(e);
      this.ensureOpen();
      this.br(v, t, f);
    });
  }

  /** a value that is 0 or 1 */
  bool01(e: TExpr): Value {
    if (e.k === 'bin' && ['==', '!=', '<', '>', '<=', '>='].includes(e.op)) return this.gen(e);
    if (e.k === 'not' || e.k === 'logic') return this.gen(e);
    return this.toBool(this.gen(e), e.type);
  }

  // ------------------------------------------------------------------ expressions
  gen(e: TExpr): Value {
    return this.at(e.pos, () => {
      this.ensureOpen();
      if (e.type.k === 'void') {
        this.genVoid_(e);
        this.ensureOpen();
        return this.i32(0); // no value: what a void expression's place holds (never read)
      }
      // an arithmetic constant expression (`N - 1`, `sizeof x * 8`, `(double)1 / 3`) is its value, as sema evaluates it
      // for initializers and case labels: computed once at translation time, in the expression's type
      if ((isInteger(e.type) || isFloat(e.type)) && e.k !== 'int' && e.k !== 'float') {
        const c = constValue(e);
        if (c && c.k !== 'addr') return this.coerce(this.gen_(c.k === 'int' ? { k: 'int', value: c.v, type: e.type, pos: e.pos } : { k: 'float', value: c.v, type: e.type, pos: e.pos }), wt(e.type));
      }
      // the value has the mid type of the expression's C type (a pointer computed as a number becomes a ptr again)
      return this.coerce(this.gen_(e), wt(e.type));
    });
  }

  gen_(e: TExpr): Value {
    const b = this.b;
    switch (e.k) {
      case 'int': {
        const w = wt(e.type);
        if (w === 'i64') return this.i64(e.value);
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
          if (this.m.nullFuncs.has(e.e.sym)) return this.toPtr(this.i32(0));
          const slot = this.m.tableSlot.get(e.e.sym);
          if (slot === undefined) return fail(e.pos, `internal: no table slot for '${e.e.sym.name}'`);
          return b['func.addr']({ func: this.m.funcIndex.get(e.e.sym)!, index: slot });
        }
        const lv = this.lvalue(e.e);
        if (lv.k !== 'mem') return fail(e.pos, 'internal: decay of a non-memory object');
        return this.addrOf(lv);
      }
      case 'addr': {
        const lv = this.lvalue(e.e);
        if (lv.k !== 'mem') return fail(e.pos, 'internal: address of a register variable');
        return this.addrOf(lv);
      }
      case 'cast':
        return this.convert(this.gen(e.e), e.e.type, e.type);
      case 'bin':
        return this.binop(e.op, e.l, e.r, e.l.type);
      case 'ptradd': {
        const p = this.gen(e.p);
        if (e.vsize) {
          const idx = this.op('i32.mul', this.r(this.gen(e.i)), this.r(this.gen(e.vsize)));
          return this.ptrAdd(this.r(p), e.neg ? this.op('i32.sub', this.i32(0), idx) : idx);
        }
        if (e.i.k === 'int') {
          const d = Number(BigInt.asIntN(32, e.i.value)) * e.size;
          if (d === 0) return p;
          return this.ptrAdd(this.r(p), this.i32(e.neg ? -d : d));
        }
        const idx = this.scale(this.gen(e.i), e.size);
        return this.ptrAdd(this.r(p), e.neg ? this.op('i32.sub', this.i32(0), idx) : idx);
      }
      case 'ptrdiff': {
        const l = this.gen(e.l);
        const d = this.op('i32.sub', this.r(l), this.gen(e.r));
        if (e.vsize) return this.opf('i32.div_s', { exact: true }, d, this.r(this.gen(e.vsize)));
        if (e.size === 1) return d;
        // C defines the difference only when it is a whole number of elements: exact
        const k = this.i32(isPow2(e.size) ? Math.log2(e.size) : e.size);
        return this.opf(isPow2(e.size) ? 'i32.shr_s' : 'i32.div_s', { exact: true }, d, k);
      }
      case 'logic': {
        // the right operand's value, or the left one's verdict (0 for &&, 1 for ||), meet as a parameter
        const right = this.block(e.op === '&&' ? 'and' : 'or');
        const join = this.block('logic', ['i32']);
        const c = this.cond(e.l);
        this.ensureOpen();
        if (e.op === '&&') {
          this.b.br(c, right.to(), join.to(this.i32(0)));
        } else this.b.br(c, join.to(this.i32(1)), right.to());
        this.ssa.edgesOut();
        this.ssa.seal(right);
        b.at(right);
        const r = this.bool01(e.r);
        this.ensureOpen();
        this.jump(join, r);
        b.at(join);
        this.ssa.seal(join);
        return join.params[0] as Value;
      }
      case 'not': {
        const w = wt(e.e.type);
        const x = this.gen(e.e);
        if (w === 'i32' || w === 'ptr') return this.op('i32.eqz', x);
        if (w === 'i64') return this.op('i64.eqz', x);
        return this.op(w === 'f32' ? 'f32.eq' : 'f64.eq', x, w === 'f32' ? b['f32.const'](0) : b['f64.const'](0n));
      }
      case 'unop': {
        const w = wt(e.type);
        const x = this.gen(e.e);
        if (e.op === '-') {
          if (w === 'f32' || w === 'f64') return this.op(`${w}.neg`, x);
          return this.opf(`${w}.sub`, { nsw: this.nsw(e.type) }, w === 'i64' ? this.i64(0n) : this.i32(0), x);
        }
        return this.op(`${w}.xor`, x, w === 'i64' ? this.i64(-1n) : this.i32(-1));
      }
      case 'cond': {
        const ty = wt(e.type);
        const join = this.block('cond', [ty]);
        if (e.omitted) {
          // GNU `c ?: b`: c evaluated once, the condition and, converted to the result type, the value when nonzero
          const ct = e.c.type;
          const c = this.gen(e.c);
          const test = wt(ct) === 'i32' ? c : this.toBool(c, ct);
          const v = this.coerce(this.convert(c, ct, e.type), ty);
          const other = this.block('else');
          this.ensureOpen();
          this.b.br(test, join.to(v), other.to());
          this.ssa.edgesOut();
          this.ssa.seal(other);
          b.at(other);
          const vb = this.gen(e.b);
          this.ensureOpen();
          this.jump(join, this.coerce(vb, ty));
        } else {
          const then = this.block('then'),
            other = this.block('else');
          this.condBranch(e.c, then, other);
          this.ssa.seal(then);
          b.at(then);
          const va = this.gen(e.a);
          this.ensureOpen();
          this.jump(join, this.coerce(va, ty));
          this.ssa.seal(other);
          b.at(other);
          const vb = this.gen(e.b);
          this.ensureOpen();
          this.jump(join, this.coerce(vb, ty));
        }
        b.at(join);
        this.ssa.seal(join);
        return join.params[0] as Value;
      }
      case 'comma':
        if (!this.sjCommas.has(e)) this.genVoid(e.l);
        return this.gen(e.r);
      case 'assign':
        return this.assign(e, true)!;
      case 'opassign':
        return this.opassign(e, true)!;
      case 'incdec':
        return this.incdec(e, true)!;
      case 'call':
        return this.call(e) ?? this.i32(0);
      case 'va_arg':
        return this.vaArg(e.ap, e.of);
      case 'builtin':
        return this.builtin(e) ?? this.i32(0);
      case 'cplx':
        return this.cplx(e);
      case 'stmtexpr': {
        const mark = this.vla.length;
        for (const s of e.body) this.stmt(s);
        this.ensureOpen();
        const v = e.last ? this.gen(e.last) : this.i32(0);
        this.endVlaScope(mark);
        return v;
      }
      case 'va_start':
      case 'va_copy':
        this.genVoid_(e);
        return this.i32(0);
    }
  }

  /** index * size, for pointer arithmetic */
  scale(idx: Value, size: number): Value {
    if (size === 1) return idx;
    if (isPow2(size)) return this.op('i32.shl', idx, this.i32(Math.log2(size)));
    return this.op('i32.mul', idx, this.i32(size));
  }

  binop(op: string, le: TExpr, re: TExpr, t: CType): Value {
    const l = this.gen(le);
    const r = this.gen(re);
    return this.binopValues(op, this.r(l), r, t, re.type);
  }

  /** a binary op on values already computed, in type t (the right operand's type rt, for shifts) */
  binopValues(op: string, l0: Value, r0: Value, t: CType, rt: CType): Value {
    // pointers are compared as the numbers they are
    const w = wt(t) === 'ptr' ? 'i32' : wt(t);
    let l = this.toInt(l0),
      r = this.toInt(r0);
    const fl = w === 'f32' || w === 'f64';
    const signed = t.k === 'ptr' ? false : fl ? true : intOf(t).signed;
    const su = signed ? '_s' : '_u';
    if (op === '<<' || op === '>>') {
      // the count has its own promoted type; mid wants the shifted operand's
      const rw = wt(rt);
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
    if (!name) throw new Error(`internal: no mid op for '${op}' on ${w}`);
    if (op === '+' || op === '-' || op === '*') return this.opf(`${w}.${name}`, { nsw: !fl && this.nsw(t) }, l, r);
    return this.op(`${w}.${name}`, l, r);
  }

  assign(e: TExpr & { k: 'assign' }, want: boolean): Value | null {
    const lv = this.lvalue(e.l);
    if (e.l.type.k === 'struct') {
      const size = sizeOf(e.l.type);
      if (lv.k !== 'mem') return fail(e.pos, 'internal: struct in a register');
      const src = this.gen(e.r);
      this.copy(this.addrOf(lv), src, size);
      return want ? this.addrOf(lv) : null;
    }
    const v = this.gen(e.r);
    this.store(lv, v);
    if (!want) return null;
    return lv.k === 'mem' && lv.bits ? this.bitsValue(lv, this.r(v)) : this.r(v);
  }

  /** l op= r, and ++/--: read, compute, write; the value is the new (or, for post, old) value */
  rmw(lv: LV, compute: (old: Value) => Value, want: boolean, post: boolean): Value | null {
    const old = this.load(lv);
    const nv = compute(old);
    this.store(lv, nv);
    if (!want) return null;
    if (post) return this.r(old);
    return lv.k === 'mem' && lv.bits ? this.bitsValue(lv, this.r(nv)) : this.r(nv);
  }

  opassign(e: TExpr & { k: 'opassign' }, want: boolean): Value | null {
    const lt = e.l.type;
    // a right operand with effects is evaluated before the left operand is read, as GCC and clang order it (C leaves
    // the order unspecified; gcc torture pr58943: `x[0] |= f()` where f changes x[0])
    const first = mayHaveEffects(e.r) ? this.gen(e.r) : null;
    const lv = this.lvalue(e.l);
    if (lt.k === 'ptr') {
      return this.rmw(
        lv,
        old => {
          const idx = this.scale(first ? this.r(first) : this.gen(e.r), e.size);
          return this.ptrAdd(old, e.op === '+' ? idx : this.op('i32.sub', this.i32(0), idx));
        },
        want,
        false,
      );
    }
    return this.rmw(
      lv,
      old => {
        const a = this.convert(old, lt, e.ct);
        const r = first ? this.r(first) : this.gen(e.r);
        const res = this.binopValues(e.op, this.r(a), r, e.ct, e.r.type);
        return this.convert(res, e.ct, lt);
      },
      want,
      false,
    );
  }

  incdec(e: TExpr & { k: 'incdec' }, want: boolean): Value | null {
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
        if (w === 'i64') return this.opf('i64.add', { nsw: this.nsw(t) }, old, this.i64(BigInt(e.delta)));
        if (t.k === 'ptr') return this.ptrAdd(old, this.i32(e.delta));
        const pt = promoteInt(t);
        return this.convert(this.opf('i32.add', { nsw: this.nsw(pt) }, old, this.i32(e.delta)), pt, t);
      },
      want,
      e.post,
    );
  }

  /** a call; its value (a struct's address for a struct result), or null without one */
  call(e: TExpr & { k: 'call' }): Value | null {
    const b = this.b;
    const m = this.m;
    // the callee's own type when it is known (a call through an unprototyped declaration)
    const ft = e.sym ? (m.canon(e.sym).type as CType & { k: 'func' }) : e.ft;
    const args: Value[] = [];
    let sret: { base: Value; offset: number } | null = null;
    if (ft.ret.k === 'struct') {
      sret = this.slot(sizeOf(ft.ret), alignOf(ft.ret));
      args.push(this.addrOf({ k: 'mem', ...sret, type: ft.ret, bits: null }));
    }
    const fixed = ft.proto ? ft.params.length : e.ft.proto ? e.ft.params.length : e.args.length;
    const extra: { a: TExpr; v: Value }[] = [];
    e.args.forEach((a, i) => {
      if (i < fixed) {
        const pt = ft.proto ? ft.params[i] : a.type;
        let n = this.gen(a);
        if (a.type.k === 'struct') {
          // by value: a copy in the caller's frame, passed by address
          const size = sizeOf(a.type);
          const s = this.slot(size, alignOf(a.type));
          const lv = { k: 'mem' as const, ...s, type: a.type, bits: null };
          this.copy(this.addrOf(lv), n, size);
          n = this.addrOf(lv);
        } else if (ft.proto && vt(pt) !== vt(a.type)) n = this.convert(n, a.type, pt);
        args.push(n);
      } else if (ft.variadic || !ft.proto) extra.push({ a, v: this.gen(a) });
      else this.genVoid(a); // more arguments than the definition takes: evaluated for their effects
    });
    // a definition in another unit that takes more parameters than this call passes (`main(argc, argv, envp)`
    // called by _start): the missing ones are zero
    if (ft.proto && e.args.length < ft.params.length) for (const pt of ft.params.slice(e.args.length)) args.push(this.zero(wt(pt)));
    // (a call's arguments may be ptr or i32 where the callee takes the other: wasm32 makes them the same)
    if (ft.variadic) {
      if (!extra.length) args.push(this.zero('ptr'));
      else {
        // the variadic arguments, each at the next offset aligned to its alignment, in a buffer in the frame
        const offs: number[] = [];
        let size = 0;
        for (const { a } of extra) {
          const al = vaAlign(a.type);
          size = Math.ceil(size / al) * al;
          offs.push(size);
          size += a.type.k === 'struct' ? sizeOf(a.type) : Math.max(sizeOf(a.type), 4);
        }
        const buf = this.slot(size, 16);
        extra.forEach(({ a, v }, k) => {
          if (a.type.k === 'struct') this.copy(this.addrOf({ k: 'mem', base: buf.base, offset: buf.offset + offs[k], type: a.type, bits: null }), v, sizeOf(a.type));
          else this.storeNode(a.type, buf.base, buf.offset + offs[k], v);
        });
        args.push(this.addrOf({ k: 'mem', ...buf, type: T.char, bits: null }));
      }
    } else if (extra.length && !ft.proto) for (const { v } of extra) args.push(v);
    const sig = m.msig(ft);
    let result: Value | null = null;
    let unwinds: boolean;
    if (e.sym && e.f.k === 'decay' && e.f.e.k === 'var' && m.funcIndex.has(e.sym)) {
      // an unprototyped call whose argument count differs from the definition's
      while (args.length > sig.params.length) args.pop();
      while (args.length < sig.params.length) args.push(this.zero(sig.params[args.length]));
      const callv = b.call(...args.map(a => this.r(a)), { func: m.funcIndex.get(e.sym)!, ty: sig.results.join(',') });
      unwinds = m.unwinds.has(e.sym);
      // a definition in another unit whose result differs from this unit's declaration (`void main()`), in Wasm's
      // types (a pointer and an int are the same there)
      // (the call site's declared result, not e.type: a struct result used as an address has a pointer type there)
      const want = e.ft.ret.k === 'void' || e.ft.ret.k === 'struct' ? null : vt(e.ft.ret);
      const got = sig.results.length ? (sig.results[0] === 'ptr' ? 'i32' : sig.results[0]) : null;
      if (want !== got && e.ft.ret.k !== 'struct' && ft.ret.k !== 'struct') result = want ? this.zero(want) : null;
      else result = got ? callv : null;
    } else {
      const ift = e.ft.proto ? e.ft : { ...e.ft, params: e.args.map(a => a.type), proto: true };
      const fsig = m.sig(ift);
      const callee = this.gen(e.f);
      const callv = b.call_indirect(...args.map(a => this.r(a)), callee, { sig: m.typeIndex(fsig.params, fsig.results), table: 0, ty: m.msig(ift).results.join(',') });
      unwinds = m.unwindTypes.has(`${fsig.params.join(',')}>${fsig.results.join(',')}`);
      m.indirect = true;
      result = fsig.results.length ? callv : null;
    }
    if (unwinds) this.unwindTest();
    if (sret) return this.addrOf({ k: 'mem', ...sret, type: ft.ret, bits: null });
    return result;
  }

  vaArg(ap: TExpr, t: CType): Value {
    const lv = this.lvalue(ap);
    const al = vaAlign(t);
    let cur = this.load(lv);
    if (al > 4) cur = this.toPtr(this.op('i32.and', this.op('i32.add', cur, this.i32(al - 1)), this.i32(-al)));
    // the caller puts each argument at an offset aligned to 4 at least, so a struct's slot is its size rounded up to 4
    const size = t.k === 'struct' ? Math.ceil(sizeOf(t) / 4) * 4 : Math.max(sizeOf(t), 4);
    // (the next argument's place: past the last one, the pointer is no longer in the caller's buffer)
    this.store(lv, this.ptrAdd(cur, this.i32(size), true));
    return t.k === 'struct' ? cur : this.loadNode(t, cur, 0);
  }

  /**
   * GCC's __sync builtins (sema): one thread, so a load, the operation and a store. a[0] is the pointer; the value
   * read is the old one, the one stored the new one
   */
  sync(e: TExpr & { k: 'builtin' }, a: Value[]): Value | null {
    const t = (e.args[0].type as CType & { k: 'ptr' }).to;
    const w = wt(t);
    const p = a[0];
    if (e.name === 'sync_release') {
      this.storeNode(t, p, 0, w === 'i64' ? this.i64(0n) : this.i32(0));
      return null;
    }
    const old = this.loadNode(t, p, 0);
    if (e.name === 'sync_cas' || e.name === 'sync_bool_cas') {
      const eq = this.op(`${w}.eq`, old, a[1]);
      this.storeNode(t, p, 0, this.b.select(a[2], old, eq));
      return e.name === 'sync_cas' ? old : eq;
    }
    const m = /^sync_(fetch_)?(\w+?)(_fetch)?$/.exec(e.name)!;
    const op = m[2];
    let nv: Value;
    if (op === 'xchg') nv = a[1];
    else if (op === 'nand') nv = this.op(`${w}.xor`, this.op(`${w}.and`, old, a[1]), w === 'i64' ? this.i64(-1n) : this.i32(-1));
    else nv = this.op(`${w}.${op}`, old, a[1]);
    this.storeNode(t, p, 0, nv);
    return m[1] ? old : nv;
  }

  builtin(e: TExpr & { k: 'builtin' }): Value | null {
    const b = this.b;
    if (e.name === 'setjmp') {
      // its work was done where its statement was split (sjSplit); here is its value
      if (e !== this.sjSite)
        return fail(
          e.pos,
          'setjmp is supported where it is evaluated first in its statement (C11 7.13.1.1: the whole controlling expression, compared with a constant, negated, or an expression statement; also `x = setjmp(env)`), not inside a statement expression',
        );
      return this.sjValue;
    }
    if (e.name === 'longjmp') {
      this.longjmp(e);
      return null;
    }
    const a0 = e.args.map(x => this.gen(x));
    const a = a0.map(v => this.r(v));
    if (e.name.startsWith('sync_')) return this.sync(e, a);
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
      case 'bswap16':
        return this.op('i32.and', this.op('i32.or', this.op('i32.shl', a[0], this.i32(8)), this.op('i32.shr_u', a[0], this.i32(8))), this.i32(0xffff));
      case 'bswap32': {
        const byte = (sh: number, to: number) => {
          const x = this.op('i32.and', this.op('i32.shr_u', a[0], this.i32(sh)), this.i32(0xff));
          return to ? this.op('i32.shl', x, this.i32(to)) : x;
        };
        return this.op('i32.or', this.op('i32.or', byte(0, 24), byte(8, 16)), this.op('i32.or', byte(16, 8), byte(24, 0)));
      }
      case 'bswap64': {
        let acc: Value | null = null;
        for (let k = 0; k < 8; k++) {
          const x = this.op('i64.and', this.op('i64.shr_u', a[0], this.i64(BigInt(8 * k))), this.i64(0xffn));
          const y = this.op('i64.shl', x, this.i64(BigInt(56 - 8 * k)));
          acc = acc ? this.op('i64.or', acc, y) : y;
        }
        return acc!;
      }
      case 'ffs': {
        // ffs(x) = 32 - clz(x & -x): the lowest set bit isolated; 0 when x is 0
        const low = this.op('i32.and', a[0], this.op('i32.sub', this.i32(0), a[0]));
        return this.op('i32.sub', this.i32(32), this.op('i32.clz', low));
      }
      case 'ffs64': {
        const low = this.op('i64.and', a[0], this.op('i64.sub', this.i64(0n), a[0]));
        return this.op('i32.sub', this.i32(64), this.op('i32.wrap_i64', this.op('i64.clz', low)));
      }
      case 'parity':
        return this.op('i32.and', this.op('i32.popcnt', a[0]), this.i32(1));
      case 'parity64':
        return this.op('i32.and', this.op('i32.wrap_i64', this.op('i64.popcnt', a[0])), this.i32(1));
      case 'clrsb':
        // the redundant sign bits: clz(x ^ (x >> 31)) - 1
        return this.op('i32.sub', this.op('i32.clz', this.op('i32.xor', a[0], this.op('i32.shr_s', a[0], this.i32(31)))), this.i32(1));
      case 'clrsb64': {
        const x = this.op('i64.xor', a[0], this.op('i64.shr_s', a[0], this.i64(63n)));
        return this.op('i32.sub', this.op('i32.wrap_i64', this.op('i64.clz', x)), this.i32(1));
      }
      case 'signbit':
        return this.op('i32.wrap_i64', this.op('i64.shr_u', this.op('i64.reinterpret_f64', a[0]), this.i64(63n)));
      case 'signbitf':
        return this.op('i32.shr_u', this.op('i32.reinterpret_f32', a[0]), this.i32(31));
      case 'isinf':
        return this.op('f64.eq', this.op('f64.abs', a[0]), b['f64.const'](0x7ff0000000000000n));
      case 'isinff':
        return this.op('f32.eq', this.op('f32.abs', a[0]), b['f32.const'](0x7f800000));
      case 'isnan':
      case 'isnanf':
        return this.op(`${e.name === 'isnan' ? 'f64' : 'f32'}.ne`, a[0], a[0]);
      case 'isfinite':
      case 'isfinitef':
      case 'isnormal':
      case 'isnormalf':
      case 'fpclassify':
      case 'fpclassifyf': {
        // |x| < inf: finite (NaN compares false); |x| >= the smallest normal: normal, or infinite
        const f = e.name.endsWith('f');
        const w = f ? 'f32' : 'f64';
        const x = a[a.length - 1];
        const abs = this.op(`${w}.abs`, x);
        const inf = f ? b['f32.const'](0x7f800000) : b['f64.const'](0x7ff0000000000000n);
        const minNormal = f ? b['f32.const'](0x00800000) : b['f64.const'](0x0010000000000000n);
        const finite = this.op(`${w}.lt`, abs, inf);
        if (e.name.startsWith('isfinite')) return finite;
        const normal = this.op('i32.and', finite, this.op(`${w}.ge`, abs, minNormal));
        if (e.name.startsWith('isnormal')) return normal;
        // fpclassify(FP_NAN, FP_INFINITE, FP_NORMAL, FP_SUBNORMAL, FP_ZERO, x)
        const zero = this.op(`${w}.eq`, x, f ? b['f32.const'](0) : b['f64.const'](0n));
        const isnan = this.op(`${w}.ne`, x, x);
        const sub = b.select(a[4], a[3], zero);
        const fin = b.select(a[2], sub, normal);
        const notnan = b.select(fin, a[1], finite);
        return b.select(a[0], notnan, isnan);
      }
      case 'isgreater':
      case 'isgreaterequal':
      case 'isless':
      case 'islessequal':
      case 'islessgreater':
      case 'isunordered': {
        const w = wt(e.args[0].type);
        if (e.name === 'isunordered') return this.op('i32.or', this.op(`${w}.ne`, a[0], a[0]), this.op(`${w}.ne`, a[1], a[1]));
        if (e.name === 'islessgreater') return this.op('i32.or', this.op(`${w}.lt`, a[0], a[1]), this.op(`${w}.gt`, a[0], a[1]));
        const op = { isgreater: 'gt', isgreaterequal: 'ge', isless: 'lt', islessequal: 'le' }[e.name as 'isless'];
        return this.op(`${w}.${op}`, a[0], a[1]);
      }
      case 'alloca': {
        // below the stack pointer, 16-aligned; the function's frame (forced here) restores the stack pointer when it
        // returns, which frees the block
        // The block has 16 bytes below it and at least 16 above it that are no one's: mid's interpreter checks
        // `inbounds` against the slots it knows, and a block (an unknown object) that starts where a callee's slot
        // ends, or ends where this frame's last slot starts, would make an address at that edge ambiguous.
        this.frameForced = true;
        const sp = this.op('i32.and', this.op('i32.sub', this.globalGet(G_SP), this.op('i32.add', a[0], this.i32(47))), this.i32(-16));
        this.globalSet(G_SP, sp);
        return this.ptrAdd(sp, this.i32(16), true);
      }
      case 'frame_address':
        return this.toPtr(this.globalGet(G_SP));
      case 'trap':
        b.unreachable();
        return null;
      case 'memory.size':
        return b['memory.size']();
      case 'memory.grow':
        return b['memory.grow'](a[0]);
      case 'memcpy':
      case 'memmove':
        b['memory.copy'](a[0], a[1], a[2]);
        return a[0];
      case 'memset':
        b['memory.fill'](a[0], a[1], a[2]);
        return a[0];
    }
    return fail(e.pos, `unsupported builtin '${e.name}'`);
  }

  /** an expression evaluated for its side effects only */
  genVoid(e: TExpr): void {
    this.at(e.pos, () => {
      this.ensureOpen();
      this.genVoid_(e);
    });
  }

  genVoid_(e: TExpr): void {
    switch (e.k) {
      case 'assign':
        return void this.assign(e, false);
      case 'opassign':
        return void this.opassign(e, false);
      case 'incdec':
        return void this.incdec(e, false);
      case 'comma':
        if (!this.sjCommas.has(e)) this.genVoid(e.l);
        return this.genVoid(e.r);
      case 'cast':
        if (e.type.k === 'void' || isInteger(e.type) || e.type.k === 'ptr' || isFloat(e.type)) return this.genVoid(e.e);
        break;
      case 'cond': {
        if (e.omitted) {
          const ct = e.c.type;
          const c = this.gen(e.c);
          const test = wt(ct) === 'i32' ? c : this.toBool(c, ct);
          const other = this.block('else'),
            join = this.block('join');
          this.ensureOpen();
          this.br(test, join, other);
          this.ssa.seal(other);
          this.b.at(other);
          this.genVoid(e.b);
          this.enterSealed(join);
          return;
        }
        const then = this.block('then'),
          other = this.block('else'),
          join = this.block('join');
        this.condBranch(e.c, then, other);
        this.ssa.seal(then);
        this.b.at(then);
        this.genVoid(e.a);
        if (this.open) this.jump(join);
        this.ssa.seal(other);
        this.b.at(other);
        this.genVoid(e.b);
        this.enterSealed(join);
        return;
      }
      case 'logic': {
        const right = this.block(e.op === '&&' ? 'and' : 'or'),
          join = this.block('join');
        if (e.op === '&&') this.condBranch(e.l, right, join);
        else this.condBranch(e.l, join, right);
        this.ssa.seal(right);
        this.b.at(right);
        this.genVoid(e.r);
        this.enterSealed(join);
        return;
      }
      case 'stmtexpr': {
        const mark = this.vla.length;
        for (const s of e.body) this.stmt(s);
        if (e.last) this.genVoid(e.last);
        this.endVlaScope(mark);
        return;
      }
      case 'int':
      case 'float':
      case 'str':
        return;
      case 'var':
      case 'rval':
        if (e.type.k === 'struct' || (e.k === 'rval' && e.e.k === 'var')) return;
        break;
      case 'va_start': {
        if (!this.vaPtr) return fail(e.pos, "'va_start' used in function with fixed arguments");
        const lv = this.lvalue(e.ap);
        return this.store(lv, this.vaPtr);
      }
      case 'va_copy': {
        const lv = this.lvalue(e.d);
        return this.store(lv, this.gen(e.s));
      }
      case 'builtin':
        this.builtin(e);
        return;
      case 'call':
        this.call(e);
        return;
    }
    if (e.type.k === 'void') {
      // what remains of void type: a builtin or call above, or casts of them
      this.gen_(e);
      return;
    }
    this.gen_(e);
  }

  // ------------------------------------------------------------------ initializers
  /** initialize an object in memory at base+off: zero it, then store each item */
  initObject(t: CType, base: Value, off: number, items: InitItem[]): void {
    const size = sizeOf(t);
    const whole = items.length === 1 && items[0].offset === 0 && (items[0].type.k === 'struct' ? sizeOf(items[0].type) === size : false);
    if ((t.k === 'struct' || t.k === 'array') && !whole && !coversAll(t, items))
      this.b['memory.fill'](this.addrOf({ k: 'mem', base, offset: off, type: t, bits: null }), this.i32(0), this.i32(size));
    for (const it of items) this.initItem(base, off, it);
  }

  initItem(base: Value, off: number, it: InitItem): void {
    this.at(it.e.pos, () => {
      this.ensureOpen();
      const o = off + it.offset;
      const lv: LV & { k: 'mem' } = { k: 'mem', base, offset: o, type: it.type, bits: it.bits };
      if (it.e.k === 'str' && it.type.k === 'array') {
        const lit = it.e.lit;
        const n = Math.min(it.type.n ?? lit.units.length, lit.units.length) * lit.size;
        return this.copy(this.addrOf(lv), this.strAddr(lit), n);
      }
      if (it.type.k === 'struct') {
        const v = this.gen(it.e);
        return this.copy(this.addrOf(lv), v, sizeOf(it.type));
      }
      this.store(lv, this.gen(it.e));
    });
  }

  // ------------------------------------------------------------------ statements
  stmt(s: TStmt): void {
    // code after a jump that no label makes reachable again is not lowered
    if (!this.open && !hasLabels(s)) return;
    this.at(s.pos, () => this.stmt_(s));
  }

  stmt_(s: TStmt): void {
    switch (s.k) {
      case 'block': {
        // a block that declares a variable length array gives the stack back where it ends
        const mark = this.vla.length;
        for (const x of s.items) this.stmt(x);
        this.endVlaScope(mark);
        return;
      }
      case 'expr':
        this.ensureOpen();
        this.sjSplit(s.e);
        return this.genVoid(s.e);
      case 'empty':
        return;
      case 'decl':
        this.ensureOpen();
        this.sjSplit(s.init);
        return this.decl(s);
      case 'if': {
        this.ensureOpen();
        this.sjSplit(s.cond);
        const then = this.block('then'),
          join = this.block('join');
        const els = s.else ? this.block('else') : join;
        this.condBranch(s.cond, then, els);
        this.ssa.seal(then);
        this.b.at(then);
        this.stmt(s.then);
        if (s.else) {
          if (this.open) this.jump(join);
          this.ssa.seal(els);
          this.b.at(els);
          this.stmt(s.else);
        }
        return this.enterSealed(join);
      }
      case 'while':
      case 'for':
      case 'do':
        return this.loop(s);
      case 'switch':
        return this.switch_(s);
      case 'case':
        this.enter(this.caseBlocks.get(s.label.id)!);
        return this.stmt(s.body);
      case 'label':
        this.enter(this.labelBlock(s.name));
        return this.stmt(s.body);
      case 'goto': {
        // the arrays in scope here and not at the label (vlaScopes refused a jump into a scope) give their stack back
        const there = this.labelVla.get(s.name) ?? [];
        const k = this.vla.findIndex(v => !there.includes(v.decl));
        if (this.open && k >= 0) this.globalSet(G_SP, this.vla[k].sp);
        if (this.open) this.jump(this.labelBlock(s.name));
        return;
      }
      case 'break': {
        const j = this.jumps[this.jumps.length - 1];
        if (this.open && this.vla.length > j.vla) this.globalSet(G_SP, this.vla[j.vla].sp);
        if (this.open) this.jump(j.brk);
        return;
      }
      case 'continue': {
        for (let k = this.jumps.length - 1; k >= 0; k--)
          if (this.jumps[k].cont) {
            if (this.open && this.vla.length > this.jumps[k].vla) this.globalSet(G_SP, this.vla[this.jumps[k].vla].sp);
            if (this.open) this.jump(this.jumps[k].cont!);
            return;
          }
        return fail(s.pos, "internal: 'continue' outside a loop");
      }
      case 'return':
        this.ensureOpen();
        this.sjSplit(s.e);
        return this.returnStmt(s.e);
    }
  }

  returnStmt(e: TExpr | null): void {
    if (!e) return this.ret(null);
    const ft = this.f.sym.type as CType & { k: 'func' };
    if (ft.ret.k === 'struct') {
      const v = this.gen(e);
      this.copy(this.sretPtr!, v, sizeOf(ft.ret));
      return this.ret(null);
    }
    if (e.type.k === 'void') {
      this.genVoid(e);
      this.ensureOpen();
      return this.ret(null);
    }
    const v = this.gen(e);
    this.ensureOpen();
    this.ret(this.coerce(this.r(v), this.results[0]));
  }

  decl(s: TStmt & { k: 'decl' }): void {
    const sym = s.sym;
    const st = this.storage.get(sym);
    if (s.vlaSize && st?.k === 'var') {
      // allocated below the stack pointer as alloca does; the end of its scope (the enclosing block's, a jump out of
      // it, the function's return) gives the stack back to where it was before
      this.ensureOpen();
      const size = this.r(this.gen(s.vlaSize));
      const before = this.globalGet(G_SP);
      this.vla.push({ decl: s, sp: before });
      const sp = this.op('i32.and', this.op('i32.sub', before, this.op('i32.add', size, this.i32(47))), this.i32(-16));
      this.globalSet(G_SP, sp);
      this.writeVar(st.x, this.ptrAdd(sp, this.i32(16), true));
      return;
    }
    if (!s.init) {
      // C11 6.2.4p6: without an initializer the value "becomes indeterminate each time the declaration is reached". A
      // variable in SSA gets a zero there; otherwise a read on a path that never assigned it would find the value of
      // the loop's previous iteration, and the variable would become a parameter of every loop head around it
      if (st?.k === 'var') {
        this.ensureOpen();
        this.writeVar(st.x, this.zero(wt(sym.type)));
      }
      return;
    }
    if (!st) return fail(s.pos, `internal: no storage for '${sym.name}'`);
    if (st.k === 'var') {
      const it = s.init[0];
      this.writeVar(st.x, it ? this.r(this.gen(it.e)) : this.zero(wt(sym.type)));
      return;
    }
    if (sym.type.k !== 'struct' && sym.type.k !== 'array' && s.init.length === 1 && !s.init[0].bits)
      return this.storeNode(sym.type, st.base, st.offset, this.gen(s.init[0].e));
    this.initObject(sym.type, st.base, st.offset, s.init);
  }

  /**
   * while (cond) body; for (init; cond; step) body; do body while (cond) — rotated: the body is the loop's header, the
   * test is at the bottom, and a copy of it guards the entry. A condition with a setjmp or a label is not copied: its
   * loop tests at the top.
   */
  loop(s: TStmt & { k: 'while' | 'for' | 'do' }): void {
    this.ensureOpen();
    if (s.k === 'for' && s.init) this.stmt(s.init);
    const cond = s.cond;
    const body = this.block('loop'),
      cont = this.block('cont'),
      exit = this.block('exit');
    const rotate = s.k !== 'do' && cond !== null && !(this.sj && findSetjmp(cond)) && !hasLabels(cond);
    let head: Block | null = null;
    if (s.k === 'do' || !cond) this.enter(body);
    else if (rotate) {
      this.condBranch(cond, body, exit);
      this.b.at(body);
    } else {
      head = this.block('head');
      this.enter(head);
      this.sjSplit(cond);
      this.condBranch(cond, body, exit);
      this.ssa.seal(body);
      this.b.at(body);
    }
    this.jumps.push({ brk: exit, cont, vla: this.vla.length });
    this.stmt(s.body);
    this.jumps.pop();
    this.enterSealed(cont);
    if (s.k === 'for' && s.step) {
      this.sjSplit(s.step);
      this.genVoid(s.step);
    }
    if (s.k === 'do') {
      this.sjSplit(cond);
      this.condBranch(cond!, body, exit);
    } else if (!cond) {
      if (this.open) this.jump(body);
    } else if (rotate) this.condBranch(cond, body, exit);
    else if (this.open) this.jump(head!);
    if (head) this.ssa.seal(head);
    else this.ssa.seal(body);
    this.b.at(exit);
    this.ssa.seal(exit);
  }

  switch_(s: TStmt & { k: 'switch' }): void {
    this.ensureOpen();
    this.sjSplit(s.e);
    const v = this.gen(s.e);
    const wide = wt(s.e.type) === 'i64';
    const exit = this.block('swexit');
    let dflt = exit;
    const cases: { lo: bigint; hi: bigint; to: Block }[] = [];
    const blocks: Block[] = [];
    for (const c of s.cases) {
      const blk = this.block(c.isDefault ? 'default' : 'case');
      this.caseBlocks.set(c.id, blk);
      blocks.push(blk);
      if (c.isDefault) dflt = blk;
      else cases.push({ lo: c.lo, hi: c.hi, to: blk });
    }
    this.ensureOpen();
    this.dispatch(this.r(v), wide, cases, dflt);
    this.jumps.push({ brk: exit, cont: null, vla: this.vla.length });
    this.stmt(s.body);
    this.jumps.pop();
    for (const blk of blocks) this.ssa.seal(blk);
    this.enterSealed(exit);
  }

  /**
   * a switch's dispatch: a dense i32 switch as a mid `switch` over its values minus the smallest (a jump table: at
   * least 4 cases, a range of at most 4096 values and at most 3 per case value plus 4), else a chain of compares
   */
  dispatch(v: Value, wide: boolean, cases: { lo: bigint; hi: bigint; to: Block }[], dflt: Block): void {
    const b = this.b;
    let n = 0;
    let min = 0n,
      max = 0n;
    for (const c of cases) {
      n += Number(c.hi - c.lo) + 1;
      if (c === cases[0] || c.lo < min) min = c.lo;
      if (c === cases[0] || c.hi > max) max = c.hi;
    }
    const range = Number(max - min) + 1;
    if (!wide && cases.length >= 4 && n <= 4096 && range <= 4096 && range <= 3 * n + 4) {
      const targets: Block[] = new Array(range).fill(dflt);
      for (const c of cases) for (let x = c.lo; x <= c.hi; x++) targets[Number(x - min)] = c.to;
      const idx = min === 0n ? v : this.op('i32.sub', v, this.i32(Number(BigInt.asIntN(32, min))));
      b.switch(idx, targets.map((t, k) => [k, t.to()]), dflt.to());
      this.ssa.edgesOut();
      return;
    }
    const w = wide ? 'i64' : 'i32';
    const k = (x: bigint) => (wide ? this.i64(x) : this.i32(Number(BigInt.asIntN(32, x))));
    for (const c of cases) {
      const test = c.lo === c.hi ? this.op(`${w}.eq`, v, k(c.lo)) : this.op(`${w}.le_u`, this.op(`${w}.sub`, v, k(c.lo)), k(c.hi - c.lo));
      const next = this.block('next');
      this.br(test, c.to, next);
      this.ssa.seal(next);
      b.at(next);
    }
    this.jump(dflt);
  }
}

const promoteInt = (t: CType): CType => (t.k === 'int' && t.rank < 3 ? T.int : t.k === 'enum' ? t.e.base : t);

/**
 * the setjmp of a statement-level expression (or an initializer list), or null. It must be where it can be evaluated
 * before everything else in the statement, since the statement's rest runs again at each return of the setjmp:
 * not in the right operand of `&&` or `||`, not in an arm of `?:`, not in a statement expression; one per statement.
 * It may be the right operand of a comma that could itself come first (`(e, setjmp(env)) == 0`): the comma's left
 * operand is then evaluated before the setjmp, once; those commas go to `commas`, outermost first. (C11 7.13.1.1
 * allows less: the whole controlling expression, compared with a constant, negated, or a whole expression statement;
 * gcc and clang accept the comma, and MicroPython's setjmp-based nlr_push uses it.)
 */
function findSetjmp(x: unknown, commas: TExpr[] = []): (TExpr & { k: 'builtin' }) | null {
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
        if (!first) fail(e.pos, 'setjmp is not supported here: it must be evaluated before the rest of its statement (C11 7.13.1.1), not after `&&` or `||`, in an arm of `?:` or in a statement expression');
        found = e;
        visit(e.args, false);
        return;
      }
      if (e.k === 'logic') {
        visit(e.l, first);
        visit(e.r, false);
        return;
      }
      if (e.k === 'comma') {
        visit(e.l, first);
        const before = found;
        visit(e.r, first);
        if (!before && found) commas.unshift(e);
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
    const n = sizeOf(it.type);
    if (it.e.k === 'str' && it.type.k === 'array' && (it.type.n ?? 0) > it.e.lit.units.length) return false;
    for (let i = 0; i < n; i++) seen[it.offset + i] = 1;
  }
  return seen.every(x => x === 1);
}
