// lib.ts — the library layer of rtq: TypeScript that builds mid for the engine's runtime. Every rtq construct lowers
// to calls on this layer, and every `extern macro` of rtq is bound to one of its methods, so the layer is the whole
// contract between the rtq compiler and mid. Runtime code can be written against it by hand before the compiler
// exists, which is what number.ts does.
//
//   RuntimeModule   a mid module of runtime functions: declare and define them by name, then `finish` gives the
//                   module with its description (one page of memory, globals top and limit) for the Wasm backend
//   Rt              one function being built: tagged values, Smis, heap fields, allocation, labels
//   Label           a mid block with typed parameters: rtq's labels, typeswitch cases and the join after an if
//
// Values are mid values: a tagged value is an i32 or an i64 by the module's Tagging (heap.ts), an rtq `bool` an i32 that
// is 0 or 1, `float64` an f64. The tag helpers below (the Smi section, field addresses, the map and the tagged pointer
// allocation returns) are the only code that knows which.

import type { AnyBuilder, AnyValue, Block, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { COLD, Mid, SsaBuilder, typedParams } from '@go-go-golems/ctk-mid';
import type { FuncType, MidIR, MidRuntime, MidType, ModuleMeta, WasmModule } from '@go-go-golems/ctk-mid';
import { HEAP_NUMBER_MAP, HEAP_OBJECT_TAG, LAYOUT, ODDBALL, SIZE, TAGGING, fieldsOf, fixedObjects, root } from './heap.ts';
import type { OddballName, Tagging } from './heap.ts';
import { ALLOCATE_RAW_SLOW, finishGc, gcGlobals } from './gc.ts';
import type { GcLayout, GcOptions } from './gc.ts';

type V = AnyValue;
type B = AnyBuilder & Record<string, any>;

/**
 * The globals of a runtime module (CTK-JS-003 design-doc/01 §5.1; CTK-JS-005 design-doc/01 §5.3):
 *
 *   0 top                the allocation pointer (i32)
 *   1 limit              the end of the allocation space (i32)
 *   2 pending_exception  the value being thrown (tagged), the_hole when none (design-doc/01 §5.7)
 *   3 gc_interval        CTK-JS-005's stress interval (i32), declared now so that the numbering stays
 *   4 root_sp            the root stack's pointer (i32): the arguments of calls in progress (CTK-JS-002 design-doc/02 §4.9)
 *   5 root_limit         the root stack's end (i32)
 *   6 abort              the reason of the last abort (i32, 0: none), exported as `abort` so that every engine can read
 *                        it after a trap (CTK-JS-002 design-doc/02 §4.6; it was global 2 there)
 *   7…11                 the collector's (CTK-JS-005, rtq/gc.ts GC_GLOBALS): the current semispace and its end, the
 *                        other semispace and its end, the stress mode's countdown
 */
export const GLOBAL = { top: 0, limit: 1, pending_exception: 2, gc_interval: 3, root_sp: 4, root_limit: 5, abort: 6, gc_space: 7, gc_space_end: 8, gc_other: 9, gc_other_end: 10, gc_countdown: 11, gc_count: 12 } as const;

/** why compiled code aborted: the value of the global `abort` after its trap (the CTK-JS-002 design §4.6) */
export const ABORT = { heapExhausted: 1, notNumberOrOddball: 2, boundaryValue: 3, rootStackOverflow: 4, unsupported: 5, internal: 6, heapVerify: 7, pruned: 8 } as const;
export const ABORT_REASONS: Readonly<Record<number, string>> = {
  [ABORT.heapExhausted]: 'the heap is full: memory cannot grow',
  [ABORT.notNumberOrOddball]: 'an operand that is not a number or an oddball (strings and objects come with CTK-JS-003 and CTK-JS-004)',
  [ABORT.boundaryValue]: 'a result that is not a number or an oddball crossed to the interpreter',
  [ABORT.rootStackOverflow]: 'the root stack overflowed (too deep a recursion)',
  [ABORT.unsupported]: 'a feature compiled code does not have yet was reached (objects and the library beyond CTK-JS-003: CTK-JS-004, CTK-JS-006)',
  [ABORT.internal]: 'an internal error of the runtime',
  [ABORT.heapVerify]: 'the heap verifier found a broken heap (CTK-JS-005)',
  [ABORT.pruned]: 'a built-in function the build found unreachable was called (prune.ts: a bug of its analysis)',
};

/** the memory of a runtime module: its first size in 64 KiB pages and the most it may grow to, where the allocation
 * space starts (it ends where the memory ends, and grows with it), and the root stack */
export interface MemoryPlan {
  pages: number;
  /** the most pages memory.grow may reach; equal to `pages` for a memory that does not grow */
  maxPages?: number;
  start: number;
  rootStack?: { base: number; size: number };
  /** the collector's layout (CTK-JS-005, rtq/gc.ts): made at `finish` for a module with a root stack */
  gc?: GcLayout;
}

/** what rtq's lowering asks of a program's image (image.ts): the tagged pointer of an internalized string, of a named
 * image object */
export interface ImageRefs {
  string(s: string): number;
  object(name: string): number;
}

export interface Label {
  readonly block: Block<any>;
  readonly types: readonly MidType[];
  readonly params: readonly V[];
}

interface Sig {
  params: MidType[];
  results: MidType[];
}

export class RuntimeModule {
  readonly ir: ModuleOf<MidIR> = Mid.module();
  private readonly sigs = new Map<string, Sig>();
  private readonly order: string[] = [];
  private readonly indices = new Map<string, number>();
  /** how wide a tagged value is; `tagged` is its mid type, for signatures */
  readonly tagging: Tagging;
  readonly tagged: MidType;
  /** the memory: its size in 64 KiB pages, and where the allocation space starts (it ends with the memory) */
  readonly memory: MemoryPlan;
  /** the imported functions, which come first in the function index space */
  readonly imports: { module: string; name: string }[] = [];
  /** the function table (table 0): function names, by table index */
  readonly table: string[] = [];
  /** the program's image, for string constants and named image objects (none in a module of builtins alone) */
  image: ImageRefs | null = null;
  /** whether the program is strict code (rtq's StrictMode) */
  strict = false;
  /** the collector's options (rtq/gc.ts): a collection every `interval` allocations (0: when the space is full), the
   * heap verifier around each collection, the first semispace's size, the image the card table covers */
  gc: GcOptions = {};
  /** the bytes the module's memory starts with: active data segments */
  readonly datas: { at: number; bytes: Uint8Array }[] = [];
  /** which functions the module exports (by default every one) */
  exported: (name: string) => boolean = () => true;
  constructor(tagging: Tagging = TAGGING, memory: MemoryPlan = { pages: 1, start: LAYOUT.allocationStart }) {
    this.tagging = tagging;
    this.tagged = tagging.type;
    this.memory = memory;
  }

  /** the module's function types, in index order (call_indirect names one by its index) */
  readonly types: FuncType[] = [];
  private readonly signatures = new Map<string, number>();
  private readonly slots = new Map<string, number>();
  /** the index of a function type, adding it the first time */
  typeIndex(params: MidType[], results: MidType[]): number {
    const key = JSON.stringify({ params, results });
    const found = this.signatures.get(key);
    if (found !== undefined) return found;
    const i = this.types.push({ params, results } as FuncType) - 1;
    this.signatures.set(key, i);
    return i;
  }

  /** import a function (before any function is declared: imports come first in the index space) */
  importFunction(module: string, name: string, params: MidType[], results: MidType[]): number {
    if (this.order.length > this.imports.length) throw new Error(`import ${module}.${name}: imports come before every declared function`);
    this.imports.push({ module, name });
    return this.declare(name, params, results);
  }

  /** a function's index in the table, adding it the first time */
  tableIndex(name: string): number {
    const found = this.slots.get(name);
    if (found !== undefined) return found;
    const i = this.table.push(name) - 1;
    this.slots.set(name, i);
    return i;
  }

  /** declare a function, so that calls to it can be built before its body */
  declare(name: string, params: MidType[], results: MidType[]): number {
    if (!this.sigs.has(name)) {
      this.sigs.set(name, { params, results });
      this.indices.set(name, this.order.length);
      this.order.push(name);
    }
    return this.index(name);
  }

  /** whether a function is declared */
  has(name: string): boolean {
    return this.sigs.has(name);
  }

  index(name: string): number {
    const i = this.indices.get(name);
    if (i === undefined) throw new Error(`no runtime function ${name}`);
    return i;
  }

  sig(name: string): Sig {
    return this.sigs.get(name)!;
  }

  /** build a function's body with an Rt */
  define(name: string, params: MidType[], results: MidType[], body: (rt: Rt, ...params: V[]) => void, dest = this.ir): void {
    const index = this.declare(name, params, results);
    const fn = dest.fn(name, params.map(() => null), (b0: unknown, ...ps: V[]) => body(new Rt(b0 as B, this), ...ps));
    Object.assign(fn.meta, { index, params, results, locals: [] });
  }

  /** the module with its description, ready for the interpreter (`context`) or the Wasm backend */
  finish(emitted?: ReadonlySet<string>): { ir: ModuleOf<MidIR>; shell: WasmModule; names: string[] } {
    // the allocator's slow path, the collector and the root stack's overflow (gc.ts)
    finishGc(this);
    const defined = new Set(this.ir.fns.map(f => f.name));
    for (const n of this.order.slice(this.imports.length))
      if (!defined.has(n) && !emitted?.has(n)) throw new Error(`${n} is declared but not defined`);
    return this.describe();
  }

  /** The declared interface. Body emission only needs signatures, indices and
   * global types. finish() fills in the initializers after the image is known. */
  describe(): { ir: ModuleOf<MidIR>; shell: WasmModule; names: string[] } {
    const names = [...this.order];
    const nImports = this.imports.length;
    const types = this.types;
    const allTypes = names.map(n => this.typeIndex(this.sig(n).params, this.sig(n).results));
    const funcs = allTypes.slice(nImports);
    const globals = moduleGlobals(this);
    const tables = this.table.length ? [{ elem: 'funcref', limits: { min: this.table.length, max: this.table.length } }] : [];
    const meta: ModuleMeta = { fnNames: names, funcTypes: allTypes.map(i => types[i]), types, imports: nImports, globals: globals.map(g => g.type), tables } as ModuleMeta;
    Object.assign(this.ir.meta, meta);
    const shell = {
      types,
      imports: this.imports.map((im, k) => ({ module: im.module, name: im.name, desc: { kind: 'func', type: allTypes[k] } })),
      funcs,
      tables,
      tags: [],
      mems: [{ limits: { min: this.memory.pages, max: this.memory.maxPages ?? this.memory.pages } }],
      globals,
      exports: [...names.filter(this.exported).map(n => ({ name: n, kind: 'func', index: names.indexOf(n) })), { name: 'memory', kind: 'memory', index: 0 }, { name: 'abort', kind: 'global', index: GLOBAL.abort }, { name: 'gc_count', kind: 'global', index: GLOBAL.gc_count }],
      start: null,
      elems: this.table.length ? [{ type: 'funcref', mode: 'active', table: 0, offset: [{ op: 'i32.const', value: 0 }], init: this.table.map(n => [{ op: 'ref.func', x: this.index(n) }]) }] : [],
      datas: this.datas.map(d => ({ mode: 'active', memory: 0, offset: [{ op: 'i32.const', value: d.at }], bytes: d.bytes })),
      codes: funcs.map(t => ({ type: t, locals: [], body: [] })),
      dataCount: null,
      names: new Map(names.map((n, i) => [i, n])),
      customs: [],
    } as unknown as WasmModule;
    return { ir: this.ir, shell, names };
  }
}

/** the bytes of a Wasm page */
export const PAGE = 65536;

/** a module's globals (GLOBAL), with their first values */
function moduleGlobals(m: { memory: MemoryPlan; tagging: Tagging }): { type: { type: MidType; mutable: boolean }; init: { op: string; value: number | bigint }[] }[] {
  const i32 = (value: number) => ({ type: { type: 'i32' as MidType, mutable: true }, init: [{ op: 'i32.const', value }] });
  const hole = root('the_hole');
  const rs = m.memory.rootStack ?? { base: 0, size: 0 };
  const gc = gcGlobals(m.memory);
  return [
    i32(m.memory.start),
    i32(gc.limit),
    m.tagging.type === 'i64' ? { type: { type: 'i64', mutable: true }, init: [{ op: 'i64.const', value: BigInt(hole) }] } : i32(hole),
    i32(gc.interval),
    i32(rs.base),
    i32(rs.base + rs.size),
    i32(0),
    ...gc.values.map(i32),
    // gc_count: the collections so far, exported for the benchmarks (CTK-JS-016 Q8)
    i32(0),
  ];
}

/** a context for mid's interpreter: the module's memory with its data written, its globals, calls between its
 * functions (a module of a RuntimeModule: by default one page, as the probes use) */
export function interpreterContext(ir: ModuleOf<MidIR>, names: string[], m?: RuntimeModule): MidRuntime & { dv: DataView } {
  const memory = m?.memory ?? { pages: 1, start: LAYOUT.allocationStart };
  let buf = new ArrayBuffer(memory.pages * PAGE);
  let u8 = new Uint8Array(buf);
  let dv = new DataView(buf);
  const max = memory.maxPages ?? memory.pages;
  /** memory.grow: a larger buffer with the same bytes (the collector takes new semispaces this way) */
  const grow = (n: number): number => {
    const old = buf.byteLength / PAGE;
    if (old + n > max) return -1;
    const next = new ArrayBuffer((old + n) * PAGE);
    new Uint8Array(next).set(u8);
    buf = next;
    u8 = new Uint8Array(buf);
    dv = new DataView(buf);
    return old;
  };
  const fail = (what: string) => () => {
    throw new Error(`${what} is not part of the rtq prototype`);
  };
  const ctx: MidRuntime & { dv: DataView } = {
    get dv() {
      return dv;
    },
    mem0: () => ({ u8, dv, size: buf.byteLength, pages: buf.byteLength / PAGE, grow, fill: (d: number, x: number, n: number) => void u8.fill(x, d, d + n), copyWithin: (d: number, from: number, n: number) => void u8.copyWithin(d, from, from + n) }),
    strictBounds: false,
    globals: moduleGlobals({ memory, tagging: m?.tagging ?? TAGGING }).map(g => ({ value: g.init[0].value })),
    stackPointer: null,
    tables: [],
    funcs: [],
    call: (func, args) => ir.run(names[func], args, ctx) as unknown[],
    callIndirect: fail('call_indirect'),
    memoryInit: fail('memory.init'),
    dataDrop: fail('data.drop'),
    tableInit: fail('table.init'),
    elemDrop: fail('elem.drop'),
    tableCopy: fail('table.copy'),
  };
  for (const d of m?.datas ?? []) u8.set(d.bytes, d.at);
  return ctx;
}

/** one runtime function being built */
export class Rt {
  private labels = 0;
  /**
   * set by rtq's lowering: mid's SSA builder, which keeps the lowering's variables and gives block parameters where a
   * variable's value differs between predecessors. Rt makes its blocks itself, so it hands each label to the builder
   * (`adopt`), records every edge after building it, and seals a label when it is bound: by then every jump to it is
   * built, except to a label made open (a loop's header), which the lowering seals after the loop's back edge.
   */
  ssa: SsaBuilder | null = null;
  /** labels not sealed when bound */
  private readonly open = new Set<Block<any>>();
  /** while above zero, every label made is marked cold (mid's COLD): the inside of an rtq `deferred` region */
  private coldDepth = 0;
  readonly b: B;
  readonly module: RuntimeModule;
  readonly tagging: Tagging;
  /** the prefix of the mid ops on tagged values: `i32.` or `i64.` */
  private readonly t: string;
  constructor(b: B, module: RuntimeModule) {
    this.b = b;
    this.module = module;
    this.tagging = module.tagging;
    this.t = `${module.tagging.type}.`;
  }

  // ---------------------------------------------------------------- constants and machine values
  int32(n: number): V {
    return this.b['i32.const'](n | 0);
  }
  float64(x: number): V {
    const dv = new DataView(new ArrayBuffer(8));
    dv.setFloat64(0, x, true);
    return this.b['f64.const']({ bits: dv.getBigUint64(0, true) });
  }

  // ---------------------------------------------------------------- tagged values (the tag helpers)
  /** a constant of the tagged width */
  taggedConst(n: number): V {
    return this.tagging.type === 'i32' ? this.int32(n) : this.b['i64.const'](BigInt(n));
  }
  /** an op on tagged values: `add` is i32.add or i64.add */
  private op(name: string, ...args: V[]): V {
    return this.b[`${this.t}${name}`](...args);
  }
  /** 1 when t is a Smi */
  isSmi(t: V): V {
    return this.op('eqz', this.op('and', t, this.taggedConst(1)));
  }
  /** a Smi's integer value, an i32 */
  smiUntag(t: V): V {
    return this.tagging.type === 'i32' ? this.b['i32.shr_s'](t, this.int32(1)) : this.b['i32.wrap_i64'](this.b['i64.shr_s'](t, this.b['i64.const'](32n)));
  }
  smiToFloat64(t: V): V {
    return this.b['f64.convert_i32_s'](this.smiUntag(t));
  }
  /** the Smi sum of two Smis; leaves for `overflow` when the sum is outside the Smi range. Two tagged Smis add to the
   * tagged sum (their tag bits are zero), and the Smi range overflows exactly when the addition of the tagged width
   * does: a sign change that neither operand has. */
  trySmiAdd(a: V, c: V, overflow: Label): V {
    const r = this.op('add', a, c);
    const failed = this.op('lt_s', this.op('and', this.op('xor', a, r), this.op('xor', c, r)), this.taggedConst(0));
    this.branchOut(failed, overflow);
    return r;
  }
  /** the Smi of an i32 that the caller knows is in the Smi range */
  smiTag(x: V): V {
    return this.tagging.type === 'i32' ? this.b['i32.shl'](x, this.int32(1)) : this.b['i64.shl'](this.b['i64.extend_i32_s'](x), this.b['i64.const'](32n));
  }
  /** an int32 as a Number: a Smi when the Smi range holds it (always, with an i64 tagging), else a new HeapNumber */
  numberFromInt32(x: V): V {
    if (this.tagging.type === 'i64') return this.smiTag(x);
    const b = this.b;
    const smi = this.smiTag(x);
    const done = this.label('Number', [this.module.tagged]);
    const boxed = this.label('boxed');
    // x fits 31 bits when shifting it left and back gives it again
    this.branchOut(b['i32.ne'](b['i32.shr_s'](smi, this.int32(1)), x), boxed);
    this.goto(done, smi);
    this.bind(boxed);
    this.goto(done, this.allocateHeapNumber(b['f64.convert_i32_s'](x)));
    return this.bind(done)[0];
  }
  /** the Smi difference of two Smis; leaves for `overflow` when it is outside the Smi range: the operands' signs differ
   * and the result's differs from the first's */
  trySmiSub(a: V, c: V, overflow: Label): V {
    const r = this.op('sub', a, c);
    const failed = this.op('lt_s', this.op('and', this.op('xor', a, c), this.op('xor', a, r)), this.taggedConst(0));
    this.branchOut(failed, overflow);
    return r;
  }
  /** 1 when an i64 holds a value of the Smi range (it survives a round trip through the Smi's width) */
  private fitsSmi(p: V): V {
    const b = this.b;
    const k = b['i64.const'](BigInt(64 - (this.tagging.smiShift === 1 ? 31 : 32)));
    return b['i64.eq'](b['i64.shr_s'](b['i64.shl'](p, k), k), p);
  }
  /** the Smi product of two Smis; leaves for `overflow` when it is outside the Smi range, or -0 (a zero product with a
   * negative operand), which no Smi holds. The product of two int32s is exact in an i64. */
  trySmiMul(a: V, c: V, overflow: Label): V {
    const b = this.b;
    const x = this.smiUntag(a);
    const y = this.smiUntag(c);
    const p = b['i64.mul'](b['i64.extend_i32_s'](x), b['i64.extend_i32_s'](y));
    this.branchOut(b['i32.eqz'](this.fitsSmi(p)), overflow);
    const r = b['i32.wrap_i64'](p);
    this.branchOut(b['i32.and'](b['i32.eqz'](r), b['i32.lt_s'](b['i32.or'](x, y), this.int32(0))), overflow);
    return this.smiTag(r);
  }
  /** the Smi quotient of two Smis when it is one; leaves for `zero` on a zero divisor, for `minusZero` when the quotient
   * is -0 (a zero dividend, a negative divisor), for `notSmi` when it is not an integer or leaves the Smi range (only
   * the smallest Smi divided by -1 does, on which i32.div_s would trap with an i64 tagging) */
  smiDiv(a: V, c: V, labels: { zero: Label; minusZero: Label; notSmi: Label }): V {
    const b = this.b;
    const x = this.smiUntag(a);
    const y = this.smiUntag(c);
    this.branchOut(b['i32.eqz'](y), labels.zero);
    this.branchOut(b['i32.and'](b['i32.eqz'](x), b['i32.lt_s'](y, this.int32(0))), labels.minusZero);
    this.branchOut(b['i32.and'](b['i32.eq'](x, this.int32(this.tagging.smiMin)), b['i32.eq'](y, this.int32(-1))), labels.notSmi);
    const q = b['i32.div_s'](x, y);
    this.branchOut(b['i32.ne'](b['i32.mul'](q, y), x), labels.notSmi);
    return this.smiTag(q);
  }
  /** the Smi remainder of two Smis; leaves for `zero` on a zero divisor (NaN), for `minusZero` when the remainder is 0
   * and the dividend negative (-0). |remainder| < |divisor|, so it is a Smi. */
  smiMod(a: V, c: V, labels: { zero: Label; minusZero: Label }): V {
    const b = this.b;
    const x = this.smiUntag(a);
    const y = this.smiUntag(c);
    this.branchOut(b['i32.eqz'](y), labels.zero);
    const r = b['i32.rem_s'](x, y);
    this.branchOut(b['i32.and'](b['i32.eqz'](r), b['i32.lt_s'](x, this.int32(0))), labels.minusZero);
    return this.smiTag(r);
  }
  /** the address of the object a tagged pointer points to, as memory takes it (an i32) */
  address(o: V): V {
    return this.tagging.type === 'i32' ? o : this.b['i32.wrap_i64'](o);
  }
  /** the tagged pointer of the object at an (i32) address */
  tagPointer(at: V): V {
    const tagged = this.tagging.type === 'i32' ? at : this.b['i64.extend_i32_u'](at);
    return this.op('add', tagged, this.taggedConst(HEAP_OBJECT_TAG));
  }

  // ---------------------------------------------------------------- heap objects
  /** where field k of the object at tagged pointer o is: the pointer as the address and k - 1 as the constant offset,
   * or, for the field at 0 (the map), the address less one (a memory offset is never negative) */
  private fieldAt(o: V, k: number): { addr: V; offset: number } {
    const offset = k - HEAP_OBJECT_TAG;
    const addr = this.address(o);
    return offset >= 0 ? { addr, offset } : { addr: this.b['i32.add'](addr, this.int32(offset)), offset: 0 };
  }
  /** the i32 field at byte offset k of the object at tagged pointer o */
  loadInt32Field(o: V, k: number): V {
    const { addr, offset } = this.fieldAt(o, k);
    return this.b['i32.load'](addr, { offset, align: 2 });
  }
  loadFloat64Field(o: V, k: number): V {
    const { addr, offset } = this.fieldAt(o, k);
    return this.b['f64.load'](addr, { offset, align: 3 });
  }
  /** the tagged field at byte offset k */
  loadTaggedField(o: V, k: number): V {
    const { addr, offset } = this.fieldAt(o, k);
    return this.b[`${this.t}load`](addr, { offset, align: this.tagging.type === 'i32' ? 2 : 3 });
  }
  /** an Oddball, a constant */
  oddball(name: OddballName): V {
    return this.taggedConst(ODDBALL[name]);
  }
  /** true or false (the Oddballs) from an rtq bool, an i32 0 or 1 */
  booleanFrom(c: V): V {
    return this.b.select(this.oddball('true'), this.oddball('false'), c);
  }
  /** a comparison of two tagged values as signed integers: for two Smis, the comparison of their values (the tag
   * shifts them, which keeps the order) */
  compareTagged(op: 'lt_s' | 'le_s' | 'gt_s' | 'ge_s' | 'eq' | 'ne', a: V, c: V): V {
    return this.op(op, a, c);
  }

  // ---------------------------------------------------------------- numbers from machine values
  /** a double as a Number: a Smi when it is an integer in the Smi range and not -0, else a new HeapNumber */
  float64ToNumber(x: V): V {
    const b = this.b;
    const i = b['i32.trunc_sat_f64_s'](x);
    const done = this.label('Number', [this.module.tagged]);
    const box = this.label('box');
    // an int32 exactly (NaN fails the test, and the infinities, which truncation saturates)
    this.branchOut(b['f64.ne'](b['f64.convert_i32_s'](i), x), box);
    // -0: zero with the sign bit
    this.branchOut(b['i32.and'](b['i32.eqz'](i), b['i64.lt_s'](b['i64.reinterpret_f64'](x), b['i64.const'](0n))), box);
    // the Smi range: all of int32 with an i64 tagging
    if (this.tagging.type === 'i32') this.branchOut(b['i32.ne'](b['i32.shr_s'](b['i32.shl'](i, this.int32(1)), this.int32(1)), i), box);
    this.goto(done, this.smiTag(i));
    this.bind(box);
    this.goto(done, this.allocateHeapNumber(x));
    return this.bind(done)[0];
  }
  /** ToInt32 of a double: 0 for NaN and the infinities; otherwise the value truncated, modulo 2^32, as a signed int32.
   * Every step is exact: t / 2^32 (a power of two), its floor, that times 2^32, and the difference, which is
   * t mod 2^32 in [0, 2^32), an integer a double holds. */
  float64ToInt32(x: V): V {
    const b = this.b;
    const done = this.label('int32', ['i32']);
    const nonfinite = this.label('nonfinite');
    this.branchOut(b['f64.ne'](b['f64.sub'](x, x), this.float64(0)), nonfinite);
    const t = b['f64.trunc'](x);
    const two32 = this.float64(2 ** 32);
    const r = b['f64.sub'](t, b['f64.mul'](b['f64.floor'](b['f64.div'](t, two32)), two32));
    this.goto(done, b['i32.wrap_i64'](b['i64.trunc_sat_f64_s'](r)));
    this.bind(nonfinite);
    this.goto(done, this.int32(0));
    return this.bind(done)[0];
  }
  /** ToInt32 of a Number: a Smi's value, or a HeapNumber's value through float64ToInt32 */
  numberToInt32(t: V): V {
    const done = this.label('int32', ['i32']);
    const smi = this.label('Smi');
    const heapNumber = this.label('HeapNumber');
    this.branch(this.isSmi(t), smi, heapNumber);
    this.bind(smi);
    this.goto(done, this.smiUntag(t));
    this.bind(heapNumber);
    this.goto(done, this.float64ToInt32(this.heapNumberValue(t)));
    return this.bind(done)[0];
  }

  /** write the objects at fixed addresses (heap.ts, fixedObjects): what a module's memory needs before any runtime
   * function reads a map or an Oddball */
  initHeap(): void {
    const b = this.b;
    for (const { at, fields } of fixedObjects(this.tagging))
      for (const [offset, kind, value] of fields) {
        const addr = this.int32(at);
        if (kind === 'tagged') b[`${this.t}store`](addr, this.taggedConst(value), { offset, align: this.tagging.type === 'i32' ? 2 : 3 });
        else if (kind === 'i32') b['i32.store'](addr, this.int32(value), { offset, align: 2 });
        else b['f64.store'](addr, this.float64(value), { offset, align: 3 });
      }
  }
  loadMap(o: V): V {
    return this.loadTaggedField(o, fieldsOf(this.tagging).map);
  }
  /** 1 when the heap object o has the map at the tagged pointer `map` */
  hasMap(o: V, map: number): V {
    return this.compareTagged('eq', this.loadMap(o), this.taggedConst(map));
  }
  heapNumberValue(o: V): V {
    return this.loadFloat64Field(o, fieldsOf(this.tagging).heapNumberValue);
  }

  /** `size` bytes from the allocation space: their address, untagged. The prototype traps when the space is used up;
   * the real allocator calls the collector there (step 6). */
  allocateRaw(size: number): V {
    return this.allocate(this.int32(size));
  }

  /** `size` bytes (an i32, a multiple of 8) from the allocation space: their address, untagged. The fast path bumps
   * `top` below `limit`; otherwise the cold path calls AllocateRawSlow (gc.ts: it collects, grows, or aborts). */
  allocate(size: V): V {
    const b = this.b;
    const top = b['global.get']({ global: GLOBAL.top, ty: 'i32' });
    const next = b['i32.add'](top, size);
    const full = this.label('heap_full');
    const done = this.label('allocated', ['i32']);
    this.markCold(full);
    // past the limit, or wrapped around 2^32
    this.branchOut(b['i32.or'](b['i32.gt_u'](next, b['global.get']({ global: GLOBAL.limit, ty: 'i32' })), b['i32.lt_u'](next, top)), full);
    b['global.set'](next, { global: GLOBAL.top });
    this.goto(done, top);
    this.bind(full);
    this.module.declare(ALLOCATE_RAW_SLOW, ['i32'], ['i32']);
    this.goto(done, this.call(ALLOCATE_RAW_SLOW, size));
    return this.bind(done)[0];
  }

  // ---------------------------------------------------------------- roots, fields of any class, exceptions (CTK-JS-003)
  /** a root (heap.ts ROOT_ADDRESS) as a tagged constant */
  root(name: string): V {
    return this.taggedConst(root(name));
  }
  /** the address of byte offset k of the object at tagged pointer o, for a load or store: its base and constant offset */
  at(o: V, k: number): { addr: V; offset: number } {
    return this.fieldAt(o, k);
  }
  /** load a field of mid type `type` (narrow: 'u8' or 'u16', zero-extended to an i32) at byte offset k of o, or at
   * `addr` + offset when the address is computed */
  load(where: { addr: V; offset: number }, type: MidType | 'u8' | 'u16'): V {
    const b = this.b;
    const { addr, offset } = where;
    if (type === 'u8') return b['i32.load8_u'](addr, { offset, align: 0 });
    if (type === 'u16') return b['i32.load16_u'](addr, { offset, align: 1 });
    if (type === 'f64') return b['f64.load'](addr, { offset, align: 3 });
    if (type === 'i64') return b['i64.load'](addr, { offset, align: 3 });
    return b['i32.load'](addr, { offset, align: 2 });
  }
  store(where: { addr: V; offset: number }, type: MidType | 'u8' | 'u16', v: V): void {
    const b = this.b;
    const { addr, offset } = where;
    if (type === 'u8') b['i32.store8'](addr, v, { offset, align: 0 });
    else if (type === 'u16') b['i32.store16'](addr, v, { offset, align: 1 });
    else if (type === 'f64') b['f64.store'](addr, v, { offset, align: 3 });
    else if (type === 'i64') b['i64.store'](addr, v, { offset, align: 3 });
    else b['i32.store'](addr, v, { offset, align: 2 });
  }
  /** where element i (an i32) of an indexed field is: the field's first element at byte offset k, `size` bytes each */
  element(o: V, k: number, i: V, size: number): { addr: V; offset: number } {
    const b = this.b;
    const scaled = size === 1 ? i : b['i32.shl'](i, this.int32(Math.log2(size)));
    return { addr: b['i32.add'](this.address(o), scaled), offset: k - HEAP_OBJECT_TAG };
  }
  /** a heap object's instance type (its map's) */
  instanceType(o: V, mapInstanceType: number): V {
    return this.loadInt32Field(this.loadMap(o), mapInstanceType);
  }
  /** 1 when the instance type t is in [lo, hi] */
  inRange(t: V, lo: number, hi: number): V {
    const b = this.b;
    return b['i32.le_u'](b['i32.sub'](t, this.int32(lo)), this.int32(hi - lo));
  }
  // ---------------------------------------------------------------- calls of JavaScript functions (CTK-JS-003 §5.6.4)
  /** the uniform signature `(closure, receiver, newTarget, argc: i32, argv: i32) → tagged`: its type index */
  jsCallType(): number {
    const t = this.module.tagged;
    return this.module.typeIndex([t, t, t, 'i32', 'i32'], [t]);
  }
  /** reserve n words of the root stack: their address (the caller restores root_sp to it after the call); an
   * overflow aborts */
  reserveRoots(n: number): V {
    const b = this.b;
    const base = b['global.get']({ global: GLOBAL.root_sp, ty: 'i32' });
    if (n === 0) return base;
    const next = b['i32.add'](base, this.int32(8 * n));
    const over = this.label('root_stack_overflow');
    this.markCold(over);
    this.branchOut(b['i32.gt_u'](next, b['global.get']({ global: GLOBAL.root_limit, ty: 'i32' })), over);
    const here = b.current;
    this.bind(over);
    this.abort(ABORT.rootStackOverflow);
    b.at(here);
    b['global.set'](next, { global: GLOBAL.root_sp });
    return base;
  }
  /** reserve n words of the root stack, n an i32 computed at run time */
  reserveRootsDynamic(n: V): V {
    const b = this.b;
    const base = b['global.get']({ global: GLOBAL.root_sp, ty: 'i32' });
    const next = b['i32.add'](base, b['i32.shl'](n, this.int32(3)));
    const over = this.label('root_stack_overflow');
    this.markCold(over);
    this.branchOut(b['i32.gt_u'](next, b['global.get']({ global: GLOBAL.root_limit, ty: 'i32' })), over);
    const here = b.current;
    this.bind(over);
    this.abort(ABORT.rootStackOverflow);
    b.at(here);
    b['global.set'](next, { global: GLOBAL.root_sp });
    return base;
  }
  /** store the tagged value v in every word from address `from` to `to` (both i32, `to` - `from` a multiple of a
   * tagged field's size) */
  fillWords(from: V, to: V, v: V): void {
    const b = this.b;
    const step = this.tagging.fieldSize;
    const head = this.label('fill', ['i32'], true);
    const each = this.label('fill_each');
    const exit = this.label('filled');
    this.goto(head, from);
    const [at] = this.bind(head);
    this.branch(b['i32.lt_u'](at, to), each, exit);
    this.bind(each);
    this.store({ addr: at, offset: 0 }, this.module.tagged, v);
    this.goto(head, b['i32.add'](at, this.int32(step)));
    this.seal(head);
    this.bind(exit);
  }
  releaseRoots(base: V): void {
    this.b['global.set'](base, { global: GLOBAL.root_sp });
  }
  /** call a JavaScript value with these arguments (they go on the root stack) through the builtin CallFunction: the
   * result, or the exception sentinel */
  callJS(callee: V, receiver: V, args: V[], newTarget: V = this.oddball('undefined')): V {
    return this.callWithArguments('CallFunction', [callee, receiver, newTarget], args);
  }
  /** a builtin `(fixed…, argc, argv)` with these arguments on the root stack */
  callWithArguments(builtin: string, fixed: V[], args: V[]): V {
    const base = this.reserveRoots(args.length);
    args.forEach((a, i) => this.store({ addr: base, offset: 8 * i }, this.module.tagged, a));
    const r = this.call(builtin, ...fixed, this.int32(args.length), base);
    this.releaseRoots(base);
    return r;
  }
  /** argument i of a uniform call: undefined past argc */
  argument(argc: V, argv: V, i: V): V {
    const b = this.b;
    const done = this.label('argument', [this.module.tagged]);
    const have = this.label('have_argument');
    const none = this.label('no_argument');
    this.branch(b['i32.lt_s'](i, argc), have, none);
    this.bind(have);
    this.goto(done, this.load({ addr: b['i32.add'](argv, b['i32.shl'](i, this.int32(3))), offset: 0 }, this.module.tagged));
    this.bind(none);
    this.goto(done, this.oddball('undefined'));
    return this.bind(done)[0];
  }

  /** the value being thrown (the_hole when none) */
  pending(): V {
    return this.b['global.get']({ global: GLOBAL.pending_exception, ty: this.module.tagged });
  }
  setPending(v: V): void {
    this.b['global.set'](v, { global: GLOBAL.pending_exception });
  }
  /** 1 when an exception is pending */
  hasPending(): V {
    return this.compareTagged('ne', this.pending(), this.root('the_hole'));
  }
  /** the value being thrown, which stops being pending (a handler's first act) */
  takePending(): V {
    const v = this.pending();
    this.setPending(this.root('the_hole'));
    return v;
  }

  /** a value only a program's image has (a string constant, an image object), in a module without one: an abort, then
   * a dummy value in an unreachable block, so that building goes on */
  withoutImage(): V {
    // a branch on a constant, so that the code after it stays reachable for the SSA builder and the verifier (mid's
    // optimizer folds it away)
    const stop = this.label('no_image');
    this.markCold(stop);
    this.branchOut(this.int32(1), stop);
    const here = this.b.current;
    this.bind(stop);
    this.abort(ABORT.unsupported);
    this.b.at(here);
    return this.taggedConst(0);
  }
  /** a named image object as a tagged constant (an abort without an image) */
  imageObject(name: string): V {
    return this.module.image ? this.taggedConst(this.module.image.object(name)) : this.withoutImage();
  }

  /** stop: record why in the global `abort`, and trap (the block ends here) */
  abort(reason: number): void {
    this.b['global.set'](this.int32(reason), { global: GLOBAL.abort });
    // a whole program (it has the host's output) says why on standard error first (runtime/js.rtq)
    if (this.module.has('fd_write') && this.module.has('ReportAbort')) this.call('ReportAbort', this.int32(reason));
    this.b.unreachable();
  }

  /** a new HeapNumber holding the f64 x: its tagged pointer */
  allocateHeapNumber(x: V): V {
    const b = this.b;
    const f = fieldsOf(this.tagging);
    const at = this.allocateRaw(SIZE.heapNumber);
    b[`${this.t}store`](at, this.taggedConst(HEAP_NUMBER_MAP), { offset: f.map, align: this.tagging.type === 'i32' ? 2 : 3 });
    b['f64.store'](at, x, { offset: f.heapNumberValue, align: 3 });
    return this.tagPointer(at);
  }

  // ---------------------------------------------------------------- control
  /** a new label with parameters of these types; an open one is not sealed when bound (see LabelSsa) */
  label(name: string, types: MidType[] = [], open = false): Label {
    const block = this.b.block(`${name}${++this.labels}`) as Block<any>;
    const params = types.length ? typedParams(this.b, block, types) : [];
    this.ssa?.adopt(block);
    if (open) this.open.add(block);
    if (this.coldDepth > 0) COLD.set(block, true);
    return { block, types, params };
  }
  /** build with every label made meanwhile marked cold: the backends lay them out last, the inliner does not count them */
  cold<T>(body: () => T): T {
    this.coldDepth++;
    try {
      return body();
    } finally {
      this.coldDepth--;
    }
  }
  /** mark one label cold: a deferred region's entry, made before the region is built */
  markCold(l: Label): void {
    COLD.set(l.block, true);
  }
  /** continue building at a label: its parameters */
  bind(l: Label): readonly V[] {
    this.b.at(l.block);
    if (this.ssa && !this.open.has(l.block) && !this.ssa.sealed.has(l.block)) this.ssa.seal(l.block);
    return l.params;
  }
  /** an open label's jumps are all built */
  seal(l: Label): void {
    this.open.delete(l.block);
    this.ssa?.seal(l.block);
  }
  goto(l: Label, ...args: V[]): void {
    if (args.length !== l.types.length) throw new Error(`${l.block.name} takes ${l.types.length} values, not ${args.length}`);
    this.b.jump(l.block.to(...args));
    this.ssa?.edgesOut();
  }
  /** to `then` when c is not zero, else to `otherwise` */
  branch(c: V, then: Label, otherwise: Label): void {
    this.b.br(c, then.block.to(), otherwise.block.to());
    this.ssa?.edgesOut();
  }
  /** to `out` when c is not zero; building goes on in a new block otherwise */
  branchOut(c: V, out: Label, ...args: V[]): void {
    const cont = this.label('ok');
    this.b.br(c, out.block.to(...args), cont.block.to());
    this.ssa?.edgesOut();
    this.bind(cont);
  }
  ret(...vs: V[]): void {
    this.b.ret(...vs);
  }
  /** a call to another runtime function: its result */
  call(name: string, ...args: V[]): V {
    const { results } = this.module.sig(name);
    return this.b.call(...args, { func: this.module.index(name), ty: results.join(',') });
  }
}
