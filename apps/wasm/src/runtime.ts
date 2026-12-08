// runtime.ts — what a running module needs beyond its code: linear memory, tables, globals, data and element
// segments, imports and exports (spec chapter 4.5, instantiation), and calls. An Instance is the context mid's eval
// lambdas receive (`module.run(name, args, instance)`), mid's `MidRuntime`: a load reads `ctx.mem0()`, a call goes
// through `ctx.call`, a frame moves `ctx.stackPointer`. Traps are thrown `Trap`s; a module that cannot be linked throws a `LinkError`.

import { decode } from './binary.ts';
import { validate } from './validate.ts';
import { translate } from './translate.ts';
import { Trap, trap, WASM2, checkParamFacts, funcTypes, funcTypeText, sameFuncType, v128 } from '@go-go-golems/ctk-mid';
import type { Features, FuncType, GlobalType, Instr, Limits, MidRuntime, ParamFacts, RefType, ValType, WasmModule, MidIR, EhRuntime, MidTag } from '@go-go-golems/ctk-mid';
import type { ModuleOf } from '@go-go-golems/compiler-toolkit';

export const PAGE = 65536;
/** the most pages the interpreter's memory grows to: a larger grow fails (returns -1), which the spec allows */
export const MAX_PAGES = 16384;

export class LinkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LinkError';
  }
}

export class Memory {
  declare buffer: ArrayBuffer;
  declare u8: Uint8Array;
  declare dv: DataView;
  declare max: number;
  declare declaredMax: number | undefined;
  constructor(limits: Limits) {
    this.declaredMax = limits.max;
    this.max = limits.max ?? 65536;
    this.setBuffer(new ArrayBuffer(limits.min * PAGE));
  }
  setBuffer(b: ArrayBuffer): void {
    this.buffer = b;
    this.u8 = new Uint8Array(b);
    this.dv = new DataView(b);
  }
  /** the size in bytes */
  get size(): number {
    return this.buffer.byteLength;
  }
  get pages(): number {
    return this.buffer.byteLength / PAGE;
  }
  get limits(): Limits {
    return { min: this.pages, max: this.declaredMax };
  }
  /** grow by n pages: the old size in pages, or -1 */
  grow(n: number): number {
    const old = this.pages;
    if (old + n > this.max || old + n > MAX_PAGES) return -1;
    if (n === 0) return old;
    let b: ArrayBuffer;
    try {
      b = new ArrayBuffer((old + n) * PAGE);
    } catch {
      return -1;
    }
    new Uint8Array(b).set(this.u8);
    this.setBuffer(b);
    return old;
  }
  fill(d: number, x: number, n: number): void {
    if (d + n > this.size) trap('out of bounds memory access');
    this.u8.fill(x & 255, d, d + n);
  }
  copyWithin(d: number, s: number, n: number): void {
    if (s + n > this.size || d + n > this.size) trap('out of bounds memory access');
    this.u8.copyWithin(d, s, s + n);
  }
}

/** a reference: a function, an external reference, or null */
export type Ref = FuncInst | ExternRef | null;

export class Table {
  declare elems: Ref[];
  declare max: number;
  declare declaredMax: number | undefined;
  declare elem: RefType;
  constructor(elem: RefType, limits: Limits, init: Ref = null) {
    this.elem = elem;
    this.declaredMax = limits.max;
    this.max = limits.max ?? 0xffffffff;
    this.elems = new Array(limits.min).fill(init);
  }
  get size(): number {
    return this.elems.length;
  }
  get limits(): Limits {
    return { min: this.size, max: this.declaredMax };
  }
  get(i: number): Ref {
    if (i >= this.elems.length) trap('out of bounds table access');
    return this.elems[i];
  }
  set(i: number, r: Ref): void {
    if (i >= this.elems.length) trap('out of bounds table access');
    this.elems[i] = r;
  }
  grow(n: number, init: Ref): number {
    const old = this.elems.length;
    if (old + n > this.max || old + n > 10_000_000) return -1;
    for (let i = 0; i < n; i++) this.elems.push(init);
    return old;
  }
  fill(i: number, r: Ref, n: number): void {
    if (i + n > this.elems.length) trap('out of bounds table access');
    this.elems.fill(r, i, i + n);
  }
}

export class Global {
  declare type: GlobalType;
  declare value: unknown;
  constructor(type: GlobalType, value: unknown) {
    this.type = type;
    this.value = value;
  }
}

/** a host function: arguments and results in the IR's representation (see numeric.ts) */
export type HostFn = (args: unknown[]) => unknown[];

export class FuncInst {
  declare type: FuncType;
  /** a function of a module: its instance and its IR function; else host */
  declare instance: Instance | null;
  declare fnName: string;
  declare host: HostFn | null;
  /** the facts of its parameters (mid's `fn.meta.paramFacts`), checked on entry; null without any */
  declare facts: readonly (ParamFacts | undefined)[] | null;
  constructor(type: FuncType, instance: Instance | null, fnName: string, host: HostFn | null) {
    this.type = type;
    this.instance = instance;
    this.fnName = fnName;
    this.host = host;
    this.facts = instance ? (instance.ir.fn(fnName).meta.paramFacts ?? null) : null;
  }
}

/** an external reference: a host value, compared by identity (ExternRef.of interns them) */
export class ExternRef {
  declare value: unknown;
  constructor(value: unknown) {
    this.value = value;
  }
  static table: Map<unknown, ExternRef> = new Map();
  static of(value: unknown): ExternRef {
    let r = ExternRef.table.get(value);
    if (!r) ExternRef.table.set(value, (r = new ExternRef(value)));
    return r;
  }
}

/** a tag of an instance: its process-global id (what an exception carries) and its type (no results) */
export class TagInst {
  declare type: FuncType;
  declare id: number;
  constructor(type: FuncType, id: number) {
    this.type = type;
    this.id = id;
  }
}

/** an exception: its tag and its payload as raw words (the IR's own values: f32/f64 their bits, a v128 two i64s) */
export class Exn {
  declare tag: TagInst;
  declare payload: unknown[];
  constructor(tag: TagInst, payload: unknown[]) {
    this.tag = tag;
    this.payload = payload;
  }
}

/** an uncaught WebAssembly exception, as the invoke API throws it (not a trap) */
export class WasmException extends Error {
  declare exn: Exn;
  constructor(exn: Exn) {
    super('uncaught exception');
    this.name = 'WasmException';
    this.exn = exn;
  }
}

/** the pending exception of the engine process: one slot, shared by every instance, so a throw in an imported
 * function reaches the caller's check; the invoke API saves and clears it at the boundary */
let ehPending: Exn | null = null;
let ehTagCounter = 0;

export type Extern =
  | { kind: 'func'; value: FuncInst }
  | { kind: 'table'; value: Table }
  | { kind: 'memory'; value: Memory }
  | { kind: 'global'; value: Global }
  | { kind: 'tag'; value: TagInst };

/** finds an import: by module and field name */
export type Resolver = (module: string, name: string) => Extern | undefined;

/** how deep calls may nest before "call stack exhausted" */
export const limits = { maxDepth: 100000 };
let depth = 0;

/** call a function with arguments in the IR's representation; returns its results as an array */
export function invoke(f: FuncInst, args: unknown[]): unknown[] {
  if (f.host) return f.host(args);
  if (depth >= limits.maxDepth) trap('call stack exhausted');
  depth++;
  try {
    if (f.facts) checkParamFacts(f.fnName, f.facts, args, f.instance!);
    return f.instance!.ir.run(f.fnName, args, f.instance!) as unknown[];
  } catch (e) {
    // The JavaScript stack ran out before maxDepth did. Other RangeErrors are bugs and pass through. Reading the
    // message can overflow the stack again (a regexp test did: "Invalid regular expression: /call stack/i: Maximum
    // call stack size exceeded"); that RangeError is a stack overflow too, and an outer invoke turns it into the trap.
    if (e instanceof RangeError && e.message.includes('call stack')) throw new Trap('call stack exhausted');
    throw e;
  } finally {
    depth--;
  }
}

/** A compiled module: decoded, validated, and translated to mid. */
export interface Compiled {
  module: WasmModule;
  ir: ModuleOf<MidIR>;
  features: Features;
}

export function compile(bytes: Uint8Array, features: Features = WASM2): Compiled {
  const module = decode(bytes, { features });
  validate(module, features);
  return { module, ir: translate(module, features), features };
}

export class Instance implements MidRuntime {
  declare module: WasmModule;
  declare ir: ModuleOf<MidIR>;
  declare features: Features;
  declare funcs: FuncInst[];
  declare tables: Table[];
  declare mems: Memory[];
  declare globals: Global[];
  declare tags: TagInst[];
  declare elems: (Ref[] | null)[];
  declare datas: (Uint8Array | null)[];
  declare exports: Map<string, Extern>;
  /** module.run's step limit, per call: none */
  declare fuel: number;
  /** every load and store is covered by an explicit check (ir.ts accessEa): an access out of bounds is a bug */
  declare strictBounds: boolean;
  constructor(c: Compiled) {
    this.module = c.module;
    this.ir = c.ir;
    this.features = c.features;
    this.funcs = [];
    this.tables = [];
    this.mems = [];
    this.globals = [];
    this.tags = [];
    this.elems = [];
    this.datas = [];
    this.exports = new Map();
    this.fuel = Infinity;
    this.strictBounds = !!c.ir.meta.boundsChecked;
  }
  mem0(): Memory {
    return this.mems[0];
  }
  /** the global `ir.meta.stackPointer` names (a module from a front end with frames), else null */
  get stackPointer(): Global | null {
    const i = this.ir.meta.stackPointer;
    return i === undefined ? null : this.globals[i];
  }
  call(func: number, args: unknown[]): unknown[] {
    return invoke(this.funcs[func], args);
  }
  callIndirect(table: number, sig: number, i: number, args: unknown[]): unknown[] {
    const t = this.tables[table];
    const k = i >>> 0;
    if (k >= t.size) trap(`undefined element ${k}`);
    const f = t.elems[k];
    if (f === null) trap(`uninitialized element ${k}`);
    if (!(f instanceof FuncInst) || !sameFuncType(f.type, this.module.types[sig])) trap('indirect call type mismatch');
    return invoke(f as FuncInst, args);
  }
  memoryInit(data: number, d: number, s: number, n: number): void {
    const bytes = this.datas[data] ?? new Uint8Array(0);
    const mem = this.mem0();
    if (s + n > bytes.length || d + n > mem.size) trap('out of bounds memory access');
    mem.u8.set(bytes.subarray(s, s + n), d);
  }
  dataDrop(data: number): void {
    this.datas[data] = null;
  }
  tableInit(table: number, elem: number, d: number, s: number, n: number): void {
    const refs = this.elems[elem] ?? [];
    const t = this.tables[table];
    if (s + n > refs.length || d + n > t.size) trap('out of bounds table access');
    for (let i = 0; i < n; i++) t.elems[d + i] = refs[s + i];
  }
  elemDrop(elem: number): void {
    this.elems[elem] = null;
  }
  tableCopy(dst: number, src: number, d: number, s: number, n: number): void {
    const td = this.tables[dst],
      ts = this.tables[src];
    if (s + n > ts.size || d + n > td.size) trap('out of bounds table access');
    // one entry at a time: spreading the entries into a call's arguments overflows the stack on a large table. Within
    // one table, a copy to higher indices goes from the end, so an overlapping source is read before it is written.
    const to = td.elems, from = ts.elems;
    if (to === from && d > s) for (let i = n - 1; i >= 0; i--) to[d + i] = from[s + i];
    else for (let i = 0; i < n; i++) to[d + i] = from[s + i];
  }
  /** evaluate a constant expression */
  evalConst(expr: Instr[]): unknown {
    const stack: unknown[] = [];
    for (const ins of expr) {
      switch (ins.op) {
        case 'i32.const':
        case 'i64.const':
        case 'f32.const':
        case 'f64.const':
        case 'v128.const':
          stack.push(ins.value);
          break;
        case 'ref.null':
          stack.push(null);
          break;
        case 'ref.func':
          stack.push(this.funcs[ins.x!]);
          break;
        case 'global.get':
          stack.push(this.globals[ins.x!].value);
          break;
        default:
          throw new Error(`not a constant instruction: ${ins.op}`);
      }
    }
    return stack.pop();
  }
  /** an export, by name */
  export(name: string): Extern | undefined {
    return this.exports.get(name);
  }

  /** the exception handling the mid EH ops read: one pending slot per process, this instance's tags */
  get eh(): EhRuntime {
    const inst = this;
    return {
      tags: inst.tags,
      alloc(tag: number): unknown {
        const t = inst.tags[tag];
        const e = new Exn(t, new Array(t.type.params.length).fill(undefined));
        ehPending = e;
        return e;
      },
      store(e: unknown, index: number, v: unknown): void {
        (e as Exn).payload[index] = v;
      },
      throwRef(e: unknown): unknown {
        if (e === null) trap('null throw');
        ehPending = e as Exn;
        return e;
      },
      check(): boolean {
        return ehPending !== null;
      },
      current(): unknown {
        return ehPending;
      },
      tag(tag: number): number {
        return inst.tags[tag].id;
      },
      tagOf(e: unknown): number {
        return (e as Exn).tag.id;
      },
      payload(tag: number, e: unknown): unknown {
        // flat words: a v128 parameter is two i64 words; one word is the word itself (the op's type says which)
        const p = (e as Exn).payload;
        return p.length === 1 ? p[0] : p.slice();
      },
      clear(): void {
        ehPending = null;
      },
    };
  }
  /** call an exported function; an uncaught exception throws a WasmException (the pending slot is this call's) */
  invoke(name: string, args: unknown[]): unknown[] {
    const e = this.exports.get(name);
    if (!e || e.kind !== 'func') throw new Error(`no exported function ${name}`);
    const saved = ehPending;
    ehPending = null;
    try {
      const out = invoke(e.value, args);
      if (ehPending !== null) {
        const exn = ehPending;
        ehPending = saved;
        throw new WasmException(exn);
      }
      return out;
    } finally {
      ehPending = saved;
    }
  }
}

const limitsMatch = (actual: Limits, expected: Limits): boolean =>
  actual.min >= expected.min &&
  (expected.max === undefined || (actual.max !== undefined && actual.max <= expected.max));

/**
 * Instantiate a compiled module (spec 4.5.4): resolve and check its imports, allocate its functions, tables, memories
 * and globals, initialize the tables and the memory from the active segments, and run the start function. A trap
 * while initializing or in the start function is thrown (the instance is lost, but what it wrote to imported tables
 * and memories stays, as the spec says).
 */
export function instantiate(c: Compiled, resolve: Resolver = () => undefined): Instance {
  const m = c.module;
  const inst = new Instance(c);
  const fts = funcTypes(m);
  const fnNames: string[] = c.ir.meta.fnNames;
  // imports
  for (const im of m.imports) {
    const ext = resolve(im.module, im.name);
    if (!ext) throw new LinkError(`unknown import ${im.module}.${im.name}`);
    if (ext.kind !== im.desc.kind) throw new LinkError(`incompatible import type: ${im.module}.${im.name} is a ${ext.kind}`);
    switch (im.desc.kind) {
      case 'func': {
        const f = ext.value as FuncInst;
        const want = m.types[im.desc.type];
        if (!sameFuncType(f.type, want))
          throw new LinkError(`incompatible import type: ${im.module}.${im.name} is ${funcTypeText(f.type)}, not ${funcTypeText(want)}`);
        inst.funcs.push(f);
        break;
      }
      case 'table': {
        const t = ext.value as Table;
        if (t.elem !== im.desc.table.elem || !limitsMatch(t.limits, im.desc.table.limits))
          throw new LinkError(`incompatible import type: table ${im.module}.${im.name}`);
        inst.tables.push(t);
        break;
      }
      case 'memory': {
        const mem = ext.value as Memory;
        if (!limitsMatch(mem.limits, im.desc.mem.limits)) throw new LinkError(`incompatible import type: memory ${im.module}.${im.name}`);
        inst.mems.push(mem);
        break;
      }
      case 'global': {
        const g = ext.value as Global;
        if (g.type.type !== im.desc.global.type || g.type.mutable !== im.desc.global.mutable)
          throw new LinkError(`incompatible import type: global ${im.module}.${im.name}`);
        inst.globals.push(g);
        break;
      }
      case 'tag': {
        const t = ext.value as TagInst;
        const want = m.types[im.desc.type];
        if (want.results.length || !sameFuncType(t.type, want))
          throw new LinkError(`incompatible import type: tag ${im.module}.${im.name}`);
        inst.tags.push(t);
        break;
      }
    }
  }
  const nImported = inst.funcs.length;
  for (let i = nImported; i < fts.length; i++) inst.funcs.push(new FuncInst(fts[i], inst, fnNames[i], null));
  for (const t of m.tables) inst.tables.push(new Table(t.elem, t.limits));
  for (const mt of m.mems) inst.mems.push(new Memory(mt.limits));
  for (const g of m.globals) inst.globals.push(new Global(g.type, inst.evalConst(g.init)));
  for (const t of m.tags) inst.tags.push(new TagInst(m.types[t], ++ehTagCounter));
  for (const e of m.exports) {
    const space = { func: inst.funcs, table: inst.tables, memory: inst.mems, global: inst.globals, tag: inst.tags }[e.kind];
    inst.exports.set(e.name, { kind: e.kind, value: space[e.index] } as Extern);
  }
  inst.elems = m.elems.map(e => e.init.map(x => inst.evalConst(x) as Ref));
  inst.datas = m.datas.map(d => d.bytes);

  if (c.features.bulkMemory) {
    // Wasm 2.0: each active segment is a table.init or memory.init, then dropped; a trap stops there
    m.elems.forEach((e, i) => {
      if (e.mode === 'active') {
        const offset = inst.evalConst(e.offset!) as number;
        inst.tableInit(e.table, i, offset >>> 0, 0, e.init.length);
      }
      if (e.mode !== 'passive') inst.elemDrop(i);
    });
    m.datas.forEach((d, i) => {
      if (d.mode === 'active') {
        const offset = inst.evalConst(d.offset!) as number;
        inst.memoryInit(i, offset >>> 0, 0, d.bytes.length);
        inst.dataDrop(i);
      }
    });
  } else {
    // Wasm 1.0: every segment must fit before any is written
    const elemAt = m.elems.map(e => (inst.evalConst(e.offset!) as number) >>> 0);
    const dataAt = m.datas.map(d => (inst.evalConst(d.offset!) as number) >>> 0);
    m.elems.forEach((e, i) => {
      if (elemAt[i] + e.init.length > inst.tables[e.table].size) throw new LinkError('elements segment does not fit');
    });
    m.datas.forEach((d, i) => {
      if (dataAt[i] + d.bytes.length > inst.mems[d.memory].size) throw new LinkError('data segment does not fit');
    });
    m.elems.forEach((e, i) => inst.tableInit(e.table, i, elemAt[i], 0, e.init.length));
    m.datas.forEach((d, i) => inst.mems[d.memory].u8.set(d.bytes, dataAt[i]));
  }
  if (m.start !== null) {
    const saved = ehPending;
    ehPending = null;
    try {
      invoke(inst.funcs[m.start], []);
      if (ehPending !== null) {
        const exn = ehPending;
        throw new WasmException(exn);
      }
    } finally {
      ehPending = saved;
    }
  }
  return inst;
}

/** a host function of a given type */
export function hostFunc(type: FuncType, f: HostFn): FuncInst {
  return new FuncInst(type, null, '', f);
}

export type { ValType };
