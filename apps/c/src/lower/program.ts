// program.ts — ProgramLower, the lowering of a whole program: which functions and globals are reachable from the
// entry points; the function indices, the type section, imports and exports, the function table; the static data (the
// strings and globals laid out from DATA_BASE, their initializers written as bytes, an address as its object's, and
// the data segments) and the stack; and the module description of the result. Each reachable function is lowered by a
// FuncLower (function.ts). The whole-program analysis of which functions may unwind a longjmp is in sjlj.ts.

import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import { Mid, WASM2 } from '@go-go-golems/ctk-mid';
import type { FuncType, MidIR, MidType, ModuleMeta, ValType, WasmModule } from '@go-go-golems/ctk-mid';
import { fail } from '../diag.ts';
import type { Pos } from '../diag.ts';
import { constValue } from '../sema/const.ts';
import type { ConstVal } from '../sema/const.ts';
import { T, alignOf, isFloat, sizeOf } from '../sema/types.ts';
import type { CType } from '../sema/types.ts';
import type { InitItem, StrLit, Sym, TExpr, TFunc } from '../sema/tast.ts';
import { walk } from '../sema/tast.ts';
import { SymMap, SymSet } from '../link/link.ts';
import type { Program } from '../link/link.ts';
import type { LowerOptions, Lowered } from './lower.ts';
import { wt, DATA_BASE, STACK_SIZE, SJLJ_GLOBALS, G_SP, G_HEAP_BASE, f32Bits, f64Bits } from './layout.ts';
import { FuncLower } from './function.ts';
import { unwindMethods } from './sjlj.ts';

/** the methods of an object of methods, as the class has them */
type Methods<T> = { [K in keyof T]: OmitThisParameter<T[K]> };

/** symbols the linker defines: addresses at the end of the static data (as wasm-ld's) */
/**
 * the symbols wasm-ld defines, which the C library declares: the end of the static data, the heap's start (above the
 * stack) and the end of the initial memory (dlmalloc's first segment is __heap_base..__heap_end), the stack's bounds
 */
const LINKER_SYMS = new Set(['__heap_base', '__heap_end', '__data_end', '__global_base', '__stack_low', '__stack_high']);

export class ProgramLower {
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
      tags: [],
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

// the methods in this directory's other modules (each object's methods are ProgramLower's, `this` typed)
export interface ProgramLower extends Methods<typeof unwindMethods> {}
Object.assign(ProgramLower.prototype, unwindMethods);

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
