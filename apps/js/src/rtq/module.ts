// Module construction, runtime image, memory plan and the interpreter context.
import type { AnyValue, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { ProgramBuilder } from '@go-go-golems/ctk-mid';
import type { MidIR, MidRuntime, MidType, WasmModule } from '@go-go-golems/ctk-mid';
import { LAYOUT, TAGGING, root } from './representation.ts';
import type { Tagging } from './representation.ts';
import { classShapes, finishGc, gcGlobals } from './gc.ts';
import type { GcLayout, GcOptions } from './gc.ts';
import { GLOBAL, PAGE } from './globals.ts';
import { offsetOf } from './types.ts';
import type { ClassType } from './types.ts';
import { Rt } from './lib.ts';

type V = AnyValue;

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

export class RuntimeModule extends ProgramBuilder {
  private classes: ReadonlyMap<string, ClassType> = new Map();
  shapes: ReturnType<typeof classShapes> = [];

  installClasses(classes: ReadonlyMap<string, ClassType>): void {
    this.classes = classes;
    this.shapes = classShapes({ classes, tagging: this.tagging });
  }

  fieldOffset(name: string, field: string): number {
    const cls = this.classes.get(name);
    if (!cls) throw new Error(`the runtime has no class ${name}`);
    return offsetOf(cls, field, this.tagging);
  }

  /** how wide a tagged value is; `tagged` is its mid type, for signatures */
  readonly tagging: Tagging;
  readonly tagged: MidType;
  /** the memory: its size in 64 KiB pages, and where the allocation space starts (it ends with the memory) */
  readonly memory: MemoryPlan;
  /** the program's image, for string constants and named image objects (none in a module of builtins alone) */
  image: ImageRefs | null = null;
  /** whether the program is strict code (rtq's StrictMode) */
  strict = false;
  /** the collector's options (rtq/gc.ts): a collection every `interval` allocations (0: when the space is full), the
   * heap verifier around each collection, the first semispace's size, the image the card table covers */
  gc: GcOptions = {};
  /** which functions the module exports (by default every one) */
  exported: (name: string) => boolean = () => true;
  constructor(tagging: Tagging = TAGGING, memory: MemoryPlan = { pages: 1, start: LAYOUT.allocationStart }) {
    super();
    this.tagging = tagging;
    this.tagged = tagging.type;
    this.memory = memory;
  }

  /** A JS builtin receives the tagged runtime helpers on top of Mid control. */
  builtin(name: string, params: MidType[], results: MidType[], body: (rt: Rt, ...params: V[]) => void, dest = this.ir): void {
    const index = this.declare(name, params, results);
    this.define(index, (b, ...ps) => body(new Rt(b, this), ...ps), dest);
  }

  override finish(emitted?: ReadonlySet<string>) {
    finishGc(this);
    return super.finish(emitted);
  }

  override describe() {
    return super.describe({
      globals: moduleGlobals(this),
      mems: [{ limits: { min: this.memory.pages, max: this.memory.maxPages ?? this.memory.pages } }],
      exports: [
        ...this.order.filter(this.exported).map(name => ({ name, kind: 'func' as const, index: this.index(name) })),
        { name: 'memory', kind: 'memory', index: 0 },
        { name: 'abort', kind: 'global', index: GLOBAL.abort },
        { name: 'gc_count', kind: 'global', index: GLOBAL.gc_count },
      ],
    });
  }
}

/** a module's globals (GLOBAL), with their first values */
function moduleGlobals(m: { memory: MemoryPlan; tagging: Tagging }): WasmModule['globals'] {
  const i32 = (value: number): WasmModule['globals'][number] => ({ type: { type: 'i32', mutable: true }, init: [{ op: 'i32.const', value }] });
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
