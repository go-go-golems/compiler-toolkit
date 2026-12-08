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
import { Mid, typedParams } from '@go-go-golems/ctk-mid';
import type { FuncType, MidIR, MidRuntime, MidType, ModuleMeta, WasmModule } from '@go-go-golems/ctk-mid';
import { HEAP_NUMBER_MAP, HEAP_OBJECT_TAG, LAYOUT, SIZE, TAGGING, fieldsOf } from './heap.ts';
import type { Tagging } from './heap.ts';

type V = AnyValue;
type B = AnyBuilder & Record<string, any>;

/** the globals of a runtime module */
export const GLOBAL = { top: 0, limit: 1 } as const;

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
  /** how wide a tagged value is; `tagged` is its mid type, for signatures */
  readonly tagging: Tagging;
  readonly tagged: MidType;
  constructor(tagging: Tagging = TAGGING) {
    this.tagging = tagging;
    this.tagged = tagging.type;
  }

  /** declare a function, so that calls to it can be built before its body */
  declare(name: string, params: MidType[], results: MidType[]): number {
    if (!this.sigs.has(name)) {
      this.sigs.set(name, { params, results });
      this.order.push(name);
    }
    return this.index(name);
  }

  index(name: string): number {
    const i = this.order.indexOf(name);
    if (i < 0) throw new Error(`no runtime function ${name}`);
    return i;
  }

  sig(name: string): Sig {
    return this.sigs.get(name)!;
  }

  /** build a function's body with an Rt */
  define(name: string, params: MidType[], results: MidType[], body: (rt: Rt, ...params: V[]) => void): void {
    const index = this.declare(name, params, results);
    const fn = this.ir.fn(name, params.map(() => null), (b0: unknown, ...ps: V[]) => body(new Rt(b0 as B, this), ...ps));
    Object.assign(fn.meta, { index, params, results, locals: [] });
  }

  /** the module with its description, ready for the interpreter (`context`) or the Wasm backend */
  finish(): { ir: ModuleOf<MidIR>; shell: WasmModule; names: string[] } {
    const names = [...this.order];
    for (const n of names) if (!this.ir.fns.some(f => f.name === n)) throw new Error(`${n} is declared but not defined`);
    const types: FuncType[] = [];
    const typeIndex = (s: Sig) => {
      const key = JSON.stringify(s);
      let i = types.findIndex(t => JSON.stringify(t) === key);
      if (i < 0) i = types.push({ params: s.params, results: s.results } as FuncType) - 1;
      return i;
    };
    const funcs = names.map(n => typeIndex(this.sig(n)));
    const globals = [
      { type: { type: 'i32', mutable: true }, init: [{ op: 'i32.const', value: LAYOUT.allocationStart }] },
      { type: { type: 'i32', mutable: true }, init: [{ op: 'i32.const', value: LAYOUT.allocationLimit }] },
    ];
    const meta: ModuleMeta = { fnNames: names, funcTypes: funcs.map(i => types[i]), types, imports: 0, globals: globals.map(g => g.type), tables: [] } as ModuleMeta;
    Object.assign(this.ir.meta, meta);
    const shell = {
      types,
      imports: [],
      funcs,
      tables: [],
      tags: [],
      mems: [{ limits: { min: 1, max: 1 } }],
      globals,
      exports: [...names.map((n, i) => ({ name: n, kind: 'func', index: i })), { name: 'memory', kind: 'memory', index: 0 }],
      start: null,
      elems: [],
      datas: [],
      codes: funcs.map(t => ({ type: t, locals: [], body: [] })),
      dataCount: null,
      names: new Map(names.map((n, i) => [i, n])),
      customs: [],
    } as unknown as WasmModule;
    return { ir: this.ir, shell, names };
  }
}

/** a context for mid's interpreter: one page of memory, the two globals, calls between the module's functions */
export function interpreterContext(ir: ModuleOf<MidIR>, names: string[]): MidRuntime & { dv: DataView } {
  const buf = new ArrayBuffer(LAYOUT.allocationLimit);
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  const fail = (what: string) => () => {
    throw new Error(`${what} is not part of the rtq prototype`);
  };
  const ctx: MidRuntime & { dv: DataView } = {
    dv,
    mem0: () => ({ u8, dv, size: buf.byteLength, pages: 1, grow: () => -1, fill: fail('memory.fill'), copyWithin: fail('memory.copy') }),
    strictBounds: false,
    globals: [{ value: LAYOUT.allocationStart }, { value: LAYOUT.allocationLimit }],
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
  return ctx;
}

/** one runtime function being built */
export class Rt {
  private labels = 0;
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
  /** the i32 field at byte offset k of the object at tagged pointer o */
  loadInt32Field(o: V, k: number): V {
    return this.b['i32.load'](this.address(o), { offset: k - HEAP_OBJECT_TAG, align: 2 });
  }
  loadFloat64Field(o: V, k: number): V {
    return this.b['f64.load'](this.address(o), { offset: k - HEAP_OBJECT_TAG, align: 3 });
  }
  /** the tagged field at byte offset k */
  loadTaggedField(o: V, k: number): V {
    return this.b[`${this.t}load`](this.address(o), { offset: k - HEAP_OBJECT_TAG, align: this.tagging.type === 'i32' ? 2 : 3 });
  }
  loadMap(o: V): V {
    return this.loadTaggedField(o, fieldsOf(this.tagging).map);
  }
  heapNumberValue(o: V): V {
    return this.loadFloat64Field(o, fieldsOf(this.tagging).heapNumberValue);
  }

  /** `size` bytes from the allocation space: their address, untagged. The prototype traps when the space is used up;
   * the real allocator calls the collector there (step 6). */
  allocateRaw(size: number): V {
    const b = this.b;
    const top = b['global.get']({ global: GLOBAL.top, ty: 'i32' });
    const next = b['i32.add'](top, this.int32(size));
    const full = this.label('heap_full');
    this.branchOut(b['i32.gt_u'](next, b['global.get']({ global: GLOBAL.limit, ty: 'i32' })), full);
    b['global.set'](next, { global: GLOBAL.top });
    const here = b.current;
    this.bind(full);
    b.unreachable();
    b.at(here);
    return top;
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
  /** a new label with parameters of these types */
  label(name: string, types: MidType[] = []): Label {
    const block = this.b.block(`${name}${++this.labels}`) as Block<any>;
    const params = types.length ? typedParams(this.b, block, types) : [];
    return { block, types, params };
  }
  /** continue building at a label: its parameters */
  bind(l: Label): readonly V[] {
    this.b.at(l.block);
    return l.params;
  }
  goto(l: Label, ...args: V[]): void {
    if (args.length !== l.types.length) throw new Error(`${l.block.name} takes ${l.types.length} values, not ${args.length}`);
    this.b.jump(l.block.to(...args));
  }
  /** to `then` when c is not zero, else to `otherwise` */
  branch(c: V, then: Label, otherwise: Label): void {
    this.b.br(c, then.block.to(), otherwise.block.to());
  }
  /** to `out` when c is not zero; building goes on in a new block otherwise */
  branchOut(c: V, out: Label, ...args: V[]): void {
    const cont = this.label('ok');
    this.b.br(c, out.block.to(...args), cont.block.to());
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
