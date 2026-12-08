// runtime.ts — what a running module needs beyond its code: linear memory, tables, globals, data and element
// segments, imports and exports (spec chapter 4.5, instantiation), and calls. An Instance is the context mid's eval
// lambdas receive (`module.run(name, args, instance)`), mid's `MidRuntime`: a load reads `ctx.mem0()`, a call goes
// through `ctx.call`, a frame moves `ctx.stackPointer`. Traps are thrown `Trap`s; a module that cannot be linked throws a `LinkError`.

import { decode } from './binary.ts';
import { validate } from './validate.ts';
import { translate } from './translate.ts';
import { Trap, trap, WASM2, checkParamFacts, funcTypes, funcTypeText, sameFuncType } from '@go-go-golems/ctk-mid';
import type { Features, FuncType, GlobalType, Instr, Limits, MidEh, MidRuntime, ParamFacts, RefType, ValType, WasmModule, MidIR } from '@go-go-golems/ctk-mid';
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

/** a tag (exception handling): its type and its identity, a number unique in the process. An imported tag is the
 * exporter's tag, so a throw of an aliased import is caught by the tag's other name. */
export class TagInst {
  declare type: FuncType;
  declare id: number;
  static next = 1;
  constructor(type: FuncType, id?: number) {
    this.type = type;
    this.id = id ?? TagInst.next++;
    if (this.id >= TagInst.next) TagInst.next = this.id + 1;
  }
}

/** an exception: its tag and its payload */
export class Exn {
  declare tag: TagInst;
  declare args: unknown[];
  constructor(tag: TagInst, args: unknown[] = []) {
    this.tag = tag;
    this.args = args;
  }
}

/** an exception that leaves the module or the function that was called: thrown by `invoke`, not a trap */
export class WasmException extends Error {
  declare exn: Exn;
  constructor(exn: Exn) {
    super(`uncaught exception (tag ${exn.tag.id})`);
    this.exn = exn;
  }
}

/**
 * The exception state of a thread (the interpreter has one process): the exception being built and the pending one.
 * It is the module's, not an instance's, because an exception crosses instances as it crosses frames: a module throws,
 * its importer catches. `pending` is what a caller tests after a call that threw.
 */
export const ehState: { building: Exn | null; pending: Exn | null } = { building: null, pending: null };

/** a reference: a function, an external reference, an exception, or null */
export type Ref = FuncInst | ExternRef | Exn | null;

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

export type Extern =
  | { kind: 'func'; value: FuncInst }
  | { kind: 'tag'; value: TagInst }
  | { kind: 'table'; value: Table }
  | { kind: 'memory'; value: Memory }
  | { kind: 'global'; value: Global };

/** finds an import: by module and field name */
export type Resolver = (module: string, name: string) => Extern | undefined;

/** how deep calls may nest before "call stack exhausted" */
export const limits = { maxDepth: 100000 };
let depth = 0;

/** call a function with arguments in the IR's representation; returns its results as an array */
export function invoke(f: FuncInst, args: unknown[]): unknown[] {
  if (f.host) return f.host(args);
  if (depth >= limits.maxDepth) trap('call stack exhausted');
  const top = depth === 0;
  depth++;
  try {
    if (f.facts) checkParamFacts(f.fnName, f.facts, args, f.instance!);
    const results = f.instance!.ir.run(f.fnName, args, f.instance!) as unknown[];
    // an exception nobody caught: it leaves the invocation (the caller of the module sees an exception, not results)
    if (top && ehState.pending) {
      const exn = ehState.pending;
      ehState.pending = null;
      ehState.building = null;
      throw new WasmException(exn);
    }
    return results;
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
  /** the tag index space (exception handling): imported tags first */
  declare tags: TagInst[];
  /** the exception state of the module's exceptions (mid's `eh.*` ops) */
  declare eh: MidEh;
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
    const self = this;
    this.eh = {
      ehBegin(tag) {
        ehState.building = new Exn(self.tags[tag]);
      },
      ehArg(slot, value) {
        if (ehState.building) ehState.building.args[slot] = value;
      },
      ehGo() {
        ehState.pending = ehState.building;
        ehState.building = null;
      },
      ehPending() {
        return ehState.pending ? 1 : 0;
      },
      ehTake() {
        const exn = ehState.pending;
        ehState.pending = null;
        return exn;
      },
      ehThrowRef(exn) {
        if (!exn) trap('null exception');
        ehState.pending = exn as Exn;
      },
      ehTagOf(exn) {
        if (!exn) trap('null exception');
        return (exn as Exn).tag.id;
      },
      ehTagId(tag) {
        return self.tags[tag].id;
      },
      ehGet(exn, slot) {
        return (exn as Exn).args[slot];
      },
    };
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
  /** call an exported function */
  invoke(name: string, args: unknown[]): unknown[] {
    const e = this.exports.get(name);
    if (!e || e.kind !== 'func') throw new Error(`no exported function ${name}`);
    return invoke(e.value, args);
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
        // a tag is compared by the identity of its type, not by its shape alone (spec: "the same type")
        const t = ext.value as TagInst;
        const want = m.types[im.desc.type];
        if (!sameFuncType(t.type, want) || (t.type.rec ?? '') !== (want.rec ?? ''))
          throw new LinkError(`incompatible import type: ${im.module}.${im.name} is ${funcTypeText(t.type)}, not ${funcTypeText(want)}`);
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
  for (const t of m.tags) inst.tags.push(new TagInst(m.types[t]));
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
  if (m.start !== null) invoke(inst.funcs[m.start], []);
  return inst;
}

/** a host function of a given type */
export function hostFunc(type: FuncType, f: HostFn): FuncInst {
  return new FuncInst(type, null, '', f);
}

export type { ValType };
