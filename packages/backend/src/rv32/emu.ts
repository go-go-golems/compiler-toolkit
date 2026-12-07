// rv32/emu.ts — a runtime for RV32 code images on packages/rv32's emulator: what the P4 firmware's runtime will do,
// in TypeScript, with the runtime functions as emulator hooks. One EmuRuntime is one machine with one address space;
// it holds every instance of a spec script (as one host process does natively), so instances import each other's
// functions, tables, memories and globals by address.
//
// The address space (HOST_LAYOUT; P4_LAYOUT puts the same things where the board has SRAM, flash and PSRAM, so that
// packages/rv32's cycle model charges them as the P4 would):
//   0x20000000  heap: contexts, function objects, tables and their elements, global cells (a bump allocator)
//   0x30000000  the stack (1 MiB; the contexts' stack limit leaves STACK_SLACK below it for leaf frames and helpers)
//   0x3f000000  hooks: the trap entry, the runtime functions, host functions (16 bytes apart; no memory behind them)
//   0x40800000  the helper library (libgcc, newlib libm), mapped once (helpers-lib.ts)
//   0x42000000  images, one per instance, each at its own address (relocated by the loader)
//   0x60000000… linear memories: each one a region exactly as large as the memory (an access past the end faults in
//               the emulator, so a missing bounds check cannot pass unnoticed), in a reservation of address space;
//               a memory that outgrows its reservation moves, and the runtime updates every context that uses it
//               (compiled code reloads s10/s11 after every memory.grow and every call through a function object)
//
// Values cross the boundary as bits: a bigint of 32 or 64 bits per Wasm value (an f32/f64 its IEEE bits, an
// externref the host's value + 1, a funcref a function object's address; 0 is null); a v128 is a bigint of 128 bits,
// byte 0 of the value the lowest (so word k is bits 32k … 32k+31), passed and stored as its four words.

import { Machine, RETURN_ADDRESS, Rv32Fault, fromUtf8, loadImage, readImage } from '@go-go-golems/rv32';
import type { Region } from '@go-go-golems/rv32';
import type { FuncType, Limits, ValType } from '@go-go-golems/ctk-mid';
import { CTX32, CTX_SYMBOL, FUNC32, RT, TABLE32, TRAP, TRAP_SYMBOL } from './abi.ts';
import { HELPERS_LIB } from './helpers-lib.ts';
import { RV32_ABI_HASH, fromBase64 } from './module.ts';
import type { ConstExpr, ImageMeta } from './module.ts';
import { assign } from './select.ts';
import type { Cls } from './ir.ts';

export const PAGE = 65536;
/** the largest memory, in pages (the interpreter's limit) */
export const MAX_PAGES = 16384;
const MAX_TABLE = 10_000_000;
/** where things are in the machine's address space */
export interface EmuLayout {
  heap: [number, number];
  stack: [number, number];
  hooks: number;
  code: [number, number];
  /** the range memories are reserved in */
  mems: [number, number];
}
/** the host layout: room for everything the spec suite does */
export const HOST_LAYOUT: EmuLayout = {
  heap: [0x20000000, 32 << 20],
  stack: [0x30000000, 1 << 20],
  hooks: 0x3f000000,
  code: [0x42000000, 0x58000000],
  mems: [0x60000000, 0xff000000],
};
/**
 * The P4's map, for the cycle model (packages/rv32 cycles/memsys.ts): contexts, tables and the stack in internal SRAM,
 * code and the helper library in flash (XIP through the L2 cache), linear memories in PSRAM.
 */
export const P4_LAYOUT: EmuLayout = {
  heap: [0x4ff00000, 0x40000],
  stack: [0x4ff40000, 0x40000],
  hooks: 0x3f000000,
  code: [0x42000000, 0x44000000],
  mems: [0x48000000, 0x4c000000],
};
/** bytes below the stack limit: leaf frames (STACK_RESERVE in emit.ts) and the helpers' frames */
const STACK_SLACK = 8192;
/** instructions per call from the host before it is abandoned */
export const STEP_LIMIT = 2_000_000_000;

export const TRAP_MESSAGES: Record<number, string> = {
  [TRAP.unreachable]: 'unreachable',
  [TRAP.divByZero]: 'integer divide by zero',
  [TRAP.overflow]: 'integer overflow',
  [TRAP.invalidConversion]: 'invalid conversion to integer',
  [TRAP.memoryOutOfBounds]: 'out of bounds memory access',
  [TRAP.undefinedElement]: 'undefined element',
  [TRAP.uninitializedElement]: 'uninitialized element',
  [TRAP.indirectCallTypeMismatch]: 'indirect call type mismatch',
  [TRAP.stackExhausted]: 'call stack exhausted',
  [TRAP.tableOutOfBounds]: 'out of bounds table access',
};

export class Trap32 extends Error {
  declare code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}
export class LinkError32 extends Error {}

export interface Mem32 {
  id: number;
  region: Region;
  base: number;
  size: number;
  max: number | undefined;
  /** the reserved address range [lo, hi) */
  lo: number;
  hi: number;
  /** contexts that use this memory: the runtime keeps their membase, memsize and memlimit */
  contexts: Set<number>;
}
export interface Table32 {
  addr: number;
  elem: 'funcref' | 'externref';
  max: number | undefined;
  /** elements the current elements array has room for */
  cap: number;
}
export interface Global32 {
  addr: number;
  type: ValType;
  mutable: boolean;
}
export type Extern32 =
  | { kind: 'func'; value: number }
  | { kind: 'table'; value: Table32 }
  | { kind: 'memory'; value: Mem32 }
  | { kind: 'global'; value: Global32 };
export type Resolver32 = (module: string, name: string) => Extern32 | undefined;

export interface Instance32 {
  id: number;
  ctx: number;
  meta: ImageMeta;
  /** the function object of each function index */
  funcs: number[];
  tables: Table32[];
  mem: Mem32 | null;
  globals: Global32[];
  exports: Map<string, Extern32>;
  elems: (bigint[] | null)[];
  datas: (Uint8Array | null)[];
  image: { base: number; symbols: Map<string, number> };
}

/** the i32 words of a Wasm value of type t: 2 for i64 and f64, 4 for v128, else 1 */
const wordsOfType = (t: string): number => (t === 'i64' || t === 'f64' ? 2 : t === 'v128' ? 4 : 1);
/** a value's words, low word first, as signed i32 numbers */
const toWords = (t: string, v: bigint): number[] =>
  Array.from({ length: wordsOfType(t) }, (_, k) => Number((v >> BigInt(32 * k)) & 0xffffffffn) | 0);
/** the value of words (each read as an unsigned 32-bit number) */
const fromWords = (ws: readonly number[]): bigint => ws.reduceRight((acc, w) => (acc << 32n) | BigInt(w >>> 0), 0n);
const typeKey = (t: FuncType) => `${t.params.join(',')}->${t.results.join(',')}`;
const sameType = (a: FuncType, b: FuncType) => typeKey(a) === typeKey(b);
const typeText = (t: FuncType) => `[${t.params.join(' ')}] -> [${t.results.join(' ')}]`;
const limitsMatch = (actual: Limits, expected: Limits): boolean =>
  actual.min >= expected.min && (expected.max === undefined || (actual.max !== undefined && actual.max <= expected.max));
const align = (n: number, a: number) => Math.ceil(n / a) * a;

/** a type's legal values, flattened: their classes (i64 and f64 are two words, v128 four) */
const flatClasses = (types: readonly ValType[]): Cls[] =>
  types.flatMap(t => (t === 'f32' ? ['f'] : new Array<Cls>(wordsOfType(t)).fill('x')) as Cls[]);

export class EmuRuntime {
  declare m: Machine;
  declare heapNext: number;
  declare codeNext: number;
  declare hooks: Map<string, number>;
  declare hookNext: number;
  /** function object → its type */
  declare ftypes: Map<number, FuncType>;
  declare typeIds: Map<string, number>;
  declare byCtx: Map<number, Instance32>;
  declare mems: Mem32[];
  declare hostCtx: number;
  declare pending: Trap32 | null;
  declare instances: number;
  declare layout: EmuLayout;
  /** runs the machine until it stops or returns: the machine's own run, or a cycle model's (see `timed`) */
  declare exec: (limit: number) => string;
  /** instructions per call from the host before it is abandoned */
  declare stepLimit: number;

  constructor({ checks = true, layout = HOST_LAYOUT }: { checks?: boolean; layout?: EmuLayout } = {}) {
    // s9-s11 are pinned: memory.grow and calls through function objects change s10/s11 on purpose
    this.m = new Machine({ checks, pinned: [25, 26, 27] });
    this.layout = layout;
    this.exec = limit => this.m.run(limit);
    this.stepLimit = STEP_LIMIT;
    this.m.map('heap', layout.heap[0], layout.heap[1], 'rw');
    this.m.map('stack', layout.stack[0], layout.stack[1], 'rw');
    const lib = new Uint8Array(HELPERS_LIB.size);
    lib.set(fromBase64(HELPERS_LIB.bytes));
    this.m.map('helpers', HELPERS_LIB.base, lib, 'rwx');
    this.heapNext = layout.heap[0] + 16;
    this.codeNext = layout.code[0];
    this.hooks = new Map();
    this.hookNext = layout.hooks;
    this.ftypes = new Map();
    this.typeIds = new Map();
    this.byCtx = new Map();
    this.mems = [];
    this.pending = null;
    this.instances = 0;
    this.installRuntime();
    this.hostCtx = this.alloc(CTX32.header);
    this.store32(this.hostCtx + CTX32.stackLimit, this.layout.stack[0] + STACK_SLACK);
  }

  // ------------------------------------------------------------------ memory of the machine
  alloc(n: number, a = 8): number {
    const at = align(this.heapNext, a);
    if (at + n > this.layout.heap[0] + this.layout.heap[1]) throw new Error('emu runtime: out of heap');
    this.heapNext = at + n;
    return at;
  }
  load32(a: number): number {
    return this.m.load32(a) >>> 0;
  }
  store32(a: number, v: number): void {
    this.m.store32(a, v | 0);
  }
  typeId(t: FuncType): number {
    const k = typeKey(t);
    let id = this.typeIds.get(k);
    if (id === undefined) this.typeIds.set(k, (id = this.typeIds.size + 1));
    return id;
  }
  /** a hook at a fresh address */
  hook(name: string, fn: (m: Machine) => void): number {
    const at = this.hookNext;
    this.hookNext += 16;
    this.m.hook(at, fn);
    this.hooks.set(name, at);
    return at;
  }
  trap(code: number, message = TRAP_MESSAGES[code]): void {
    this.pending = new Trap32(code, message);
    this.m.stop('trap');
  }

  // ------------------------------------------------------------------ linear memories
  reserve(size: number, max: number | undefined): [number, number] {
    let want = Math.max(16 << 20, 2 * size, PAGE);
    if (max !== undefined) want = Math.min(want, Math.max(max * PAGE, PAGE));
    want = align(Math.max(want, size, PAGE), PAGE);
    const taken = this.mems.map(m => [m.lo, m.hi]).sort((p, q) => p[0] - q[0]);
    const [MEM_LO, MEM_HI] = this.layout.mems;
    let at = MEM_LO;
    for (const [lo, hi] of taken) {
      if (at + want <= lo) break;
      at = Math.max(at, hi + PAGE); // a guard page between reservations
    }
    if (at + want > MEM_HI) throw new Error('emu runtime: out of address space for memories');
    return [at, at + want];
  }
  newMemory(limits: Limits): Mem32 {
    const size = limits.min * PAGE;
    const [lo, hi] = this.reserve(size, limits.max);
    const id = this.mems.length;
    const mem: Mem32 = { id, region: this.m.map(`mem${id}`, lo, size, 'rw'), base: lo, size, max: limits.max, lo, hi, contexts: new Set() };
    this.mems.push(mem);
    return mem;
  }
  /** write a memory's base and size into a context */
  bindMemory(ctx: number, mem: Mem32 | null): void {
    const size = mem ? mem.size : 0;
    this.store32(ctx + CTX32.membase, mem ? mem.base : 0);
    this.store32(ctx + CTX32.memsize, size);
    this.store32(ctx + CTX32.memlimit, size >= 8 ? size - 7 : 0);
    this.store32(ctx + CTX32.memory, mem ? mem.id + 1 : 0);
  }
  /** grow by n pages: the old size in pages, or -1 */
  grow(mem: Mem32, n: number): number {
    const old = mem.size / PAGE;
    if (n === 0) return old;
    if (old + n > (mem.max ?? 65536) || old + n > MAX_PAGES) return -1;
    const size = (old + n) * PAGE;
    if (mem.base + size <= mem.hi) this.m.resize(mem.region, size);
    else {
      const bytes = mem.region.bytes;
      mem.lo = mem.hi = 0; // free the old reservation for the search
      let lo: number, hi: number;
      try {
        [lo, hi] = this.reserve(size, mem.max);
      } catch {
        return -1;
      }
      this.m.unmap(mem.region);
      const fresh = new Uint8Array(size);
      fresh.set(bytes);
      mem.region = this.m.map(`mem${mem.id}`, lo, fresh, 'rw');
      Object.assign(mem, { base: lo, lo, hi });
    }
    mem.size = size;
    for (const ctx of mem.contexts) this.bindMemory(ctx, mem);
    return old;
  }

  // ------------------------------------------------------------------ tables
  newTable(elem: 'funcref' | 'externref', limits: Limits): Table32 {
    const addr = this.alloc(TABLE32.bytes);
    const cap = Math.max(limits.min, 4);
    this.store32(addr + TABLE32.elems, this.alloc(4 * cap, 4));
    this.store32(addr + TABLE32.size, limits.min);
    this.store32(addr + TABLE32.max, limits.max ?? 0xffffffff);
    return { addr, elem, max: limits.max, cap };
  }
  tableSize(t: Table32): number {
    return this.load32(t.addr + TABLE32.size);
  }
  tableElem(t: Table32, i: number): number {
    return this.load32(this.load32(t.addr + TABLE32.elems) + 4 * i);
  }
  setTableElem(t: Table32, i: number, r: number): void {
    this.store32(this.load32(t.addr + TABLE32.elems) + 4 * i, r);
  }
  tableGrow(t: Table32, n: number, init: number): number {
    const old = this.tableSize(t);
    if (old + n > (t.max ?? 0xffffffff) || old + n > MAX_TABLE) return -1;
    if (old + n > t.cap) {
      const cap = Math.max(old + n, 2 * t.cap);
      let arr: number;
      try {
        arr = this.alloc(4 * cap, 4);
      } catch {
        return -1;
      }
      this.m.write(arr, this.m.read(this.load32(t.addr + TABLE32.elems), 4 * old));
      this.store32(t.addr + TABLE32.elems, arr);
      t.cap = cap;
    }
    this.store32(t.addr + TABLE32.size, old + n);
    for (let i = 0; i < n; i++) this.setTableElem(t, old + i, init);
    return old;
  }
  limitsOfTable(t: Table32): Limits {
    return { min: this.tableSize(t), max: t.max };
  }

  // ------------------------------------------------------------------ the runtime functions (hooks)
  installRuntime(): void {
    const m = this.m;
    const u = (i: number) => m.x[10 + i] >>> 0;
    const inst = () => {
      const i = this.byCtx.get(u(0));
      if (!i) throw new Error(`emu runtime: no instance with context 0x${u(0).toString(16)}`);
      return i;
    };
    this.hook(TRAP_SYMBOL, mm => {
      const code = mm.x[31] >>> 0;
      const idx = mm.x[30] >>> 0;
      const msg = TRAP_MESSAGES[code] ?? `trap ${code}`;
      this.trap(code, code === TRAP.undefinedElement || code === TRAP.uninitializedElement ? `${msg} ${idx}` : msg);
    });
    const oob = () => this.trap(TRAP.memoryOutOfBounds);
    const toob = () => this.trap(TRAP.tableOutOfBounds);
    const mem = () => inst().mem!;
    this.hook(RT.memoryGrow, mm => mm.ret(this.grow(mem(), u(1))));
    this.hook(RT.memoryFill, mm => {
      const me = mem();
      const [d, val, n] = [u(1), u(2), u(3)];
      if (d + n > me.size) return oob();
      me.region.bytes.fill(val & 255, d, d + n);
      mm.ret();
    });
    this.hook(RT.memoryCopy, mm => {
      const me = mem();
      const [d, s, n] = [u(1), u(2), u(3)];
      if (s + n > me.size || d + n > me.size) return oob();
      me.region.bytes.copyWithin(d, s, s + n);
      mm.ret();
    });
    this.hook(RT.memoryInit, mm => {
      const i = inst();
      const [seg, d, s, n] = [u(1), u(2), u(3), u(4)];
      const bytes = i.datas[seg] ?? new Uint8Array(0);
      if (s + n > bytes.length || d + n > i.mem!.size) return oob();
      i.mem!.region.bytes.set(bytes.subarray(s, s + n), d);
      mm.ret();
    });
    this.hook(RT.dataDrop, mm => {
      inst().datas[u(1)] = null;
      mm.ret();
    });
    this.hook(RT.tableGet, mm => {
      const t = inst().tables[u(1)];
      const i = u(2);
      if (i >= this.tableSize(t)) return toob();
      mm.ret(this.tableElem(t, i));
    });
    this.hook(RT.tableSet, mm => {
      const t = inst().tables[u(1)];
      const i = u(2);
      if (i >= this.tableSize(t)) return toob();
      this.setTableElem(t, i, u(3));
      mm.ret();
    });
    this.hook(RT.tableSize, mm => mm.ret(this.tableSize(inst().tables[u(1)])));
    this.hook(RT.tableGrow, mm => mm.ret(this.tableGrow(inst().tables[u(1)], u(3), u(2))));
    this.hook(RT.tableFill, mm => {
      const t = inst().tables[u(1)];
      const [i, r, n] = [u(2), u(3), u(4)];
      if (i + n > this.tableSize(t)) return toob();
      for (let k = 0; k < n; k++) this.setTableElem(t, i + k, r);
      mm.ret();
    });
    this.hook(RT.tableCopy, mm => {
      const ins = inst();
      const [td, ts] = [ins.tables[u(1)], ins.tables[u(2)]];
      const [d, s, n] = [u(3), u(4), u(5)];
      if (s + n > this.tableSize(ts) || d + n > this.tableSize(td)) return toob();
      const vals = Array.from({ length: n }, (_, k) => this.tableElem(ts, s + k));
      vals.forEach((r, k) => this.setTableElem(td, d + k, r));
      mm.ret();
    });
    this.hook(RT.tableInit, mm => {
      const ins = inst();
      const t = ins.tables[u(1)];
      const refs = ins.elems[u(2)] ?? [];
      const [d, s, n] = [u(3), u(4), u(5)];
      if (s + n > refs.length || d + n > this.tableSize(t)) return toob();
      for (let k = 0; k < n; k++) this.setTableElem(t, d + k, Number(refs[s + k]));
      mm.ret();
    });
    this.hook(RT.elemDrop, mm => {
      inst().elems[u(1)] = null;
      mm.ret();
    });
  }

  /**
   * a host function: a function object whose code is a hook that runs `fn` on the bits of the arguments. Arguments
   * past the registers are where the caller stored them, at its sp (the hook is entered by the call, which leaves sp
   * as it was), as `call` puts them for a function it calls (WASI's path_open, CTK-011: 9 parameters, two i64)
   */
  hostFunc(type: FuncType, fn: (args: bigint[]) => bigint[] = () => []): number {
    const at = this.hook(`host${this.hooks.size}`, mm => {
      const args = this.readValues(type.params, (cls, i) => (cls === 'f' ? mm.f[10 + i] : mm.x[10 + i]) >>> 0, mm.x[2] >>> 0);
      const res = fn(args);
      this.writeValues(type.results, res, 'reg');
      mm.ret();
    });
    const f = this.alloc(FUNC32.size);
    this.store32(f + FUNC32.code, at);
    this.store32(f + FUNC32.ctx, this.hostCtx);
    this.store32(f + FUNC32.typeid, this.typeId(type));
    this.ftypes.set(f, type);
    return f;
  }

  // ------------------------------------------------------------------ values at the boundary
  /** Wasm values (bits) of `types` from the internal convention's places: `reg(cls, i)` reads the i-th register */
  readValues(types: readonly ValType[], reg: (cls: Cls, i: number) => number, stack: number | false): bigint[] {
    const cls = flatClasses(types);
    const locs = assign(cls);
    let xi = 0,
      fi = 0;
    const words = cls.map((c, i) => {
      const l = locs[i];
      if (typeof l === 'string') return c === 'f' ? reg('f', fi++) : reg('x', xi++);
      if (stack === false) throw new Error('emu runtime: a host function with stack values');
      return this.load32(stack + 4 * l);
    });
    let k = 0;
    return types.map(t => {
      const n = wordsOfType(t);
      k += n;
      return fromWords(words.slice(k - n, k));
    });
  }
  /** Wasm values (bits) to the internal convention's places: registers, and stack words at `stack` */
  writeValues(types: readonly ValType[], vals: readonly bigint[], stack: number | 'reg'): void {
    const words: number[] = types.flatMap((t, i) => toWords(t, vals[i]));
    const cls = flatClasses(types);
    const locs = assign(cls);
    words.forEach((w, i) => {
      const l = locs[i];
      if (typeof l === 'string') {
        if (cls[i] === 'f') this.m.f[10 + Number(l.slice(2))] = w >>> 0;
        else this.m.x[10 + Number(l.slice(1))] = w;
      } else {
        if (stack === 'reg') throw new Error('emu runtime: a host function with stack values');
        this.store32(stack + 4 * l, w);
      }
    });
  }

  // ------------------------------------------------------------------ calls from the host
  /** call a function object with Wasm values (bits); returns its results, or throws Trap32 */
  call(f: number, args: readonly bigint[]): bigint[] {
    const t = this.ftypes.get(f);
    if (!t) throw new Error(`emu runtime: 0x${f.toString(16)} is not a function object`);
    const m = this.m;
    const words = Math.max(assign(flatClasses(t.params)).filter(l => typeof l === 'number').length, assign(flatClasses(t.results)).filter(l => typeof l === 'number').length);
    const sp = this.layout.stack[0] + this.layout.stack[1] - align(4 * words, 16);
    this.writeValues(t.params, args, sp);
    const ctx = this.load32(f + FUNC32.ctx);
    m.x[25] = ctx;
    m.x[26] = this.load32(ctx + CTX32.memlimit);
    m.x[27] = this.load32(ctx + CTX32.membase);
    const depth = m.depth;
    this.pending = null;
    m.enter(this.load32(f + FUNC32.code), [], { sp });
    let reason: string;
    try {
      reason = this.exec(this.stepLimit);
    } catch (e) {
      m.unwind(depth);
      if (e instanceof Rv32Fault) throw new Error(`emulator fault (a compiler or runtime bug): ${e.message}`);
      throw e;
    }
    if (reason === 'trap') {
      m.unwind(depth);
      throw this.pending ?? new Error('emu runtime: trap without a code');
    }
    if (reason !== 'return') {
      m.unwind(depth);
      throw new Error(`emu runtime: the call stopped (${reason}) after ${this.stepLimit} instructions`);
    }
    if (m.x[2] >>> 0 !== sp) throw new Error(`emu runtime: sp is 0x${(m.x[2] >>> 0).toString(16)} after the call, expected 0x${sp.toString(16)}`);
    return this.readValues(t.results, (cls, i) => (cls === 'f' ? m.f[10 + i] : m.x[10 + i]) >>> 0, sp);
  }

  // ------------------------------------------------------------------ instances
  evalConst(e: ConstExpr, inst: Instance32): bigint {
    const [op, s] = e;
    switch (op) {
      case 0x41:
        return BigInt(Number(s) >>> 0);
      case 0x42:
        return BigInt.asUintN(64, BigInt(s));
      case 0x43:
        return BigInt(Number(s) >>> 0);
      case 0x44:
        return BigInt(s);
      case 0xd0:
        return 0n;
      case 0xd2:
        return BigInt(inst.funcs[Number(s)]);
      case 0x23: {
        const g = inst.globals[Number(s)];
        return this.readGlobal(g);
      }
      case 0xfd0c:
        return BigInt(s);
    }
    throw new Error(`emu runtime: constant op 0x${op.toString(16)}`);
  }
  readGlobal(g: Global32): bigint {
    return fromWords(Array.from({ length: wordsOfType(g.type) }, (_, k) => this.load32(g.addr + 4 * k)));
  }
  writeGlobal(g: Global32, v: bigint): void {
    toWords(g.type, v).forEach((w, k) => this.store32(g.addr + 4 * k, w));
  }
  newGlobal(type: ValType, mutable: boolean, v: bigint): Global32 {
    const g = { addr: this.alloc(type === 'v128' ? 16 : 8), type, mutable };
    this.writeGlobal(g, v);
    return g;
  }

  /** Instantiate an image (spec 4.5.4, as runtime.ts): link, allocate, initialize, run the start function. */
  instantiate(bytes: Uint8Array, resolve: Resolver32): Instance32 {
    const img = readImage(bytes);
    if (img.abiHash !== RV32_ABI_HASH >>> 0) throw new Error(`emu runtime: the image's ABI hash is 0x${img.abiHash.toString(16)}`);
    const meta = JSON.parse(fromUtf8(img.meta)) as ImageMeta;
    const types: FuncType[] = meta.types;
    // imports, checked before anything is allocated
    const funcs: number[] = [];
    const tables: Table32[] = [];
    const globals: Global32[] = [];
    let mem: Mem32 | null = null;
    for (const im of meta.imports) {
      const ext = resolve(im.module, im.name);
      if (!ext) throw new LinkError32(`unknown import ${im.module}.${im.name}`);
      if (ext.kind !== im.kind) throw new LinkError32(`incompatible import type: ${im.module}.${im.name} is a ${ext.kind}`);
      switch (ext.kind) {
        case 'func': {
          const have = this.ftypes.get(ext.value)!;
          const want = types[im.type!];
          if (!sameType(have, want)) throw new LinkError32(`incompatible import type: ${im.module}.${im.name} is ${typeText(have)}, not ${typeText(want)}`);
          funcs.push(ext.value);
          break;
        }
        case 'table':
          if (ext.value.elem !== im.elem || !limitsMatch(this.limitsOfTable(ext.value), im.limits!))
            throw new LinkError32(`incompatible import type: table ${im.module}.${im.name}`);
          tables.push(ext.value);
          break;
        case 'memory':
          if (!limitsMatch({ min: ext.value.size / PAGE, max: ext.value.max }, im.limits!))
            throw new LinkError32(`incompatible import type: memory ${im.module}.${im.name}`);
          mem = ext.value;
          break;
        case 'global':
          if (ext.value.type !== im.global!.type || ext.value.mutable !== im.global!.mutable)
            throw new LinkError32(`incompatible import type: global ${im.module}.${im.name}`);
          globals.push(ext.value);
          break;
      }
    }
    // the context, the code, the function objects
    const ctx = this.alloc(meta.ctx.size, 16);
    const inst: Instance32 = { id: ++this.instances, ctx, meta, funcs, tables, mem, globals, exports: new Map(), elems: [], datas: [], image: { base: 0, symbols: new Map() } };
    this.store32(ctx + CTX32.stackLimit, this.layout.stack[0] + STACK_SLACK);
    this.store32(ctx + CTX32.instance, inst.id);
    const size = align(img.code.length, 4096);
    if (this.codeNext + size > this.layout.code[1]) throw new Error('emu runtime: out of code space');
    const loaded = loadImage(this.m, bytes, {
      base: this.codeNext,
      abiHash: RV32_ABI_HASH,
      name: `image${inst.id}`,
      resolve: n => (n === CTX_SYMBOL ? ctx : (this.hooks.get(n) ?? HELPERS_LIB.symbols[n])),
    });
    this.codeNext += size;
    inst.image = { base: loaded.base, symbols: loaded.symbols };
    const nIF = funcs.length;
    meta.funcs.slice(nIF).forEach((fd, j) => {
      const f = ctx + meta.ctx.funcObjs[j];
      const code = loaded.symbols.get(fd.sym!);
      if (code === undefined) throw new Error(`emu runtime: the image has no ${fd.sym}`);
      this.store32(f + FUNC32.code, code);
      this.store32(f + FUNC32.ctx, ctx);
      this.store32(f + FUNC32.typeid, this.typeId(types[fd.type]));
      this.store32(f + FUNC32.instance, inst.id);
      this.ftypes.set(f, types[fd.type]);
      funcs.push(f);
    });
    types.forEach((t, i) => this.store32(ctx + meta.ctx.typeids[i], this.typeId(t)));
    funcs.slice(0, nIF).forEach((f, i) => this.store32(ctx + meta.ctx.importFuncs[i], f));
    // tables, memory, globals
    for (const t of meta.tables) tables.push(this.newTable(t.elem as 'funcref' | 'externref', t.limits));
    tables.forEach((t, i) => this.store32(ctx + meta.ctx.tables[i], t.addr));
    if (!meta.memImported && meta.mem) mem = this.newMemory(meta.mem);
    inst.mem = mem;
    if (mem) mem.contexts.add(ctx);
    this.bindMemory(ctx, mem);
    this.byCtx.set(ctx, inst);
    const nIG = globals.length;
    globals.forEach((g, i) => this.store32(ctx + meta.ctx.globals[i], g.addr));
    meta.globals.forEach((g, j) => {
      const cell: Global32 = { addr: ctx + meta.ctx.globals[nIG + j], type: g.type, mutable: g.mutable };
      this.writeGlobal(cell, this.evalConst(g.init, inst));
      globals.push(cell);
    });
    for (const e of meta.exports) {
      const value = { func: funcs, table: tables, memory: [mem], global: globals }[e.kind as 'func']![e.index];
      inst.exports.set(e.name, { kind: e.kind, value } as Extern32);
    }
    inst.elems = meta.elems.map(e => e.items.map(x => this.evalConst(x, inst)));
    inst.datas = meta.datas.map(d => fromBase64(d.bytes));
    // segments
    const tableInit = (t: number, e: number, d: number, n: number) => {
      const refs = inst.elems[e] ?? [];
      if (n > refs.length || d + n > this.tableSize(tables[t])) throw new Trap32(TRAP.tableOutOfBounds, TRAP_MESSAGES[TRAP.tableOutOfBounds]);
      for (let k = 0; k < n; k++) this.setTableElem(tables[t], d + k, Number(refs[k]));
    };
    const memoryInit = (seg: number, d: number) => {
      const bytes = inst.datas[seg] ?? new Uint8Array(0);
      if (!mem || d + bytes.length > mem.size) throw new Trap32(TRAP.memoryOutOfBounds, TRAP_MESSAGES[TRAP.memoryOutOfBounds]);
      mem.region.bytes.set(bytes, d);
    };
    if (meta.v2) {
      meta.elems.forEach((e, i) => {
        if (e.mode === 'active') tableInit(e.table, i, Number(this.evalConst(e.offset!, inst)), e.items.length);
        if (e.mode !== 'passive') inst.elems[i] = null;
      });
      meta.datas.forEach((d, i) => {
        if (d.mode === 'active') {
          memoryInit(i, Number(this.evalConst(d.offset!, inst)));
          inst.datas[i] = null;
        }
      });
    } else {
      const elemAt = meta.elems.map(e => Number(this.evalConst(e.offset!, inst)));
      const dataAt = meta.datas.map(d => Number(this.evalConst(d.offset!, inst)));
      meta.elems.forEach((e, i) => {
        if (elemAt[i] + e.items.length > this.tableSize(tables[e.table])) throw new LinkError32('elements segment does not fit');
      });
      meta.datas.forEach((d, i) => {
        if (!mem || dataAt[i] + inst.datas[i]!.length > mem.size) throw new LinkError32('data segment does not fit');
      });
      meta.elems.forEach((e, i) => tableInit(e.table, i, elemAt[i], e.items.length));
      meta.datas.forEach((_, i) => memoryInit(i, dataAt[i]));
    }
    if (meta.start !== null) this.call(funcs[meta.start], []);
    return inst;
  }

  /** the spectest host module (the spec interpreter's): globals 666, a table, a memory, print functions */
  spectest(): Map<string, Extern32> {
    const ex = new Map<string, Extern32>();
    const g = (name: string, type: ValType, v: bigint) => ex.set(name, { kind: 'global', value: this.newGlobal(type, false, v) });
    g('global_i32', 'i32', 666n);
    g('global_i64', 'i64', 666n);
    g('global_f32', 'f32', 0x4426a666n);
    g('global_f64', 'f64', 0x4084d4cccccccccdn);
    ex.set('table', { kind: 'table', value: this.newTable('funcref', { min: 10, max: 20 }) });
    ex.set('memory', { kind: 'memory', value: this.newMemory({ min: 1, max: 2 }) });
    const print = (name: string, params: ValType[]) => ex.set(name, { kind: 'func', value: this.hostFunc({ params, results: [] }) });
    print('print', []);
    print('print_i32', ['i32']);
    print('print_i64', ['i64']);
    print('print_f32', ['f32']);
    print('print_f64', ['f64']);
    print('print_i32_f32', ['i32', 'f32']);
    print('print_f64_f64', ['f64', 'f64']);
    return ex;
  }
}
