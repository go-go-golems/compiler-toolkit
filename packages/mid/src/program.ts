// Frontends own symbol resolution and memory layout. Mid owns function indices,
// signature interning, and the relationship between the module and its IR.
import { optimization } from './opt/pipeline.ts';
import type { AnyBuilder, AnyValue, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { Mid } from './ir.ts';
import type { MidIR, MidType, ModuleMeta } from './ir.ts';
import { WASM3 } from './module.ts';
import type { Features, FuncType, ValType, WasmModule } from './module.ts';
import { internType } from './functions.ts';
import type { StepLimit } from './instrument/limit.ts';
import type { ProfileLayout } from './instrument/read.ts';

export interface MidProgram {
  module: WasmModule;
  ir: ModuleOf<MidIR>;
  features: Features;
  /** Counters in program memory, independent of frontend training feedback. */
  profile?: ProfileLayout;
  /** where the counter of a step limit is (instrument/limit.ts's limitMid) */
  stepLimit?: StepLimit;
}

export class FunctionTypes {
  readonly types: FuncType[] = [];
  private readonly signatures = new Map<string, number>();

  typeIndex(params: MidType[], results: MidType[]): number {
    const external = (ty: MidType): ValType => ty === 'ptr' ? 'i32' : ty;
    const type = { params: params.map(external), results: results.map(external) };
    const key = `${type.params.join(',')}>${type.results.join(',')}`;
    const known = this.signatures.get(key);
    if (known !== undefined) return known;
    const i = this.types.push(type) - 1;
    this.signatures.set(key, i);
    return i;
  }
}

interface ImportFunction { module: string; name: string; type: number }
interface Signature { params: MidType[]; results: MidType[] }
interface Layout {
  globals?: WasmModule['globals'];
  mems?: WasmModule['mems'];
  exports?: WasmModule['exports'];
}
interface Description extends Required<Layout> {
  names: string[];
  debugNames?: string[];
  types: FuncType[];
  imports: ImportFunction[];
  funcs: number[];
  table: number[];
  /** C reserves the first slot for the null function pointer. */
  tableBase?: number;
  datas: { at: number; bytes: Uint8Array }[];
}

/** Construct both index spaces after the frontend has resolved names. */
export function describeModule(ir: ModuleOf<MidIR>, d: Description): WasmModule {
  const { types, imports, names, funcs, globals, mems, exports, table, tableBase = 0 } = d;
  const count = table.length + tableBase;
  const tables: WasmModule['tables'] = count ? [{ elem: 'funcref', limits: { min: count, max: count } }] : [];
  const meta: ModuleMeta = {
    fnNames: names, imports: imports.length, types,
    funcTypes: [...imports.map(i => types[i.type]), ...funcs.map(i => types[i])],
    globals: globals.map(g => g.type), tables,
  };
  Object.assign(ir.meta, meta);
  return {
    types, imports: imports.map(i => ({ module: i.module, name: i.name, desc: { kind: 'func', type: i.type } })),
    funcs, tables, tags: [], mems, globals, exports, start: null,
    elems: table.length ? [{ type: 'funcref', mode: 'active', table: 0, offset: [{ op: 'i32.const', value: tableBase }], init: table.map(x => [{ op: 'ref.func', x }]) }] : [],
    datas: d.datas.map(d => ({ mode: 'active', memory: 0, offset: [{ op: 'i32.const', value: d.at }], bytes: d.bytes })),
    codes: funcs.map(type => ({ type, locals: [], body: [] })), dataCount: null,
    names: new Map((d.debugNames ?? names).map((n, i) => [i, n])), customs: [],
  };
}

/**
 * Add a function to a finished module, after those it defines, so that no function index moves. `body` builds it from
 * its parameters, as `ProgramBuilder.define` does. Returns its function index.
 */
export function appendFunction(
  module: WasmModule, ir: ModuleOf<MidIR>, name: string, type: { params: MidType[]; results: MidType[] },
  body: (builder: AnyBuilder, ...args: AnyValue[]) => void,
): number {
  const meta = ir.meta as ModuleMeta;
  if (meta.fnNames.includes(name)) throw new Error(`appendFunction: ${name} exists already`);
  const external = (ty: MidType): ValType => ty === 'ptr' ? 'i32' : ty;
  const signature = { params: type.params.map(external), results: type.results.map(external) };
  const t = internType(module, ir, signature);
  const index = meta.fnNames.push(name) - 1;
  meta.funcTypes.push(module.types[t]);
  module.funcs.push(t);
  module.codes.push({ type: t, locals: [], body: [] });
  module.names.set(index, name);
  const fn = ir.fn(name, type.params.map(() => null), (b, ...args) => body(b as AnyBuilder, ...args));
  Object.assign(fn.meta, { index, params: type.params, results: type.results, locals: [] });
  return index;
}

export interface ProgramOptions extends Layout {
  features?: Features;
  /** a Mid of the front end's own (`createMid().use(…)`), such as one with computed goto (goto.ts); default: standard Mid */
  ir?: { module(): unknown };
}

export class ProgramBuilder extends FunctionTypes {
  readonly ir: ModuleOf<MidIR>;
  readonly imports: { module: string; name: string }[] = [];
  readonly table: string[] = [];
  readonly datas: Description['datas'] = [];
  readonly features: Features;
  private readonly layout: Layout;
  private readonly exports: WasmModule['exports'] = [];
  private readonly sigs = new Map<string, Signature>();
  protected readonly order: string[] = [];
  private readonly indices = new Map<string, number>();
  private readonly slots = new Map<string, number>();

  constructor(opts: ProgramOptions = {}) {
    super();
    this.ir = (opts.ir ?? Mid).module() as ModuleOf<MidIR>;
    this.features = opts.features ?? WASM3;
    this.layout = opts;
  }

  importFunction(module: string, name: string, params: MidType[], results: MidType[]): number {
    if (this.order.length > this.imports.length) throw new Error(`import ${module}.${name}: imports come before every declared function`);
    this.imports.push({ module, name });
    return this.declare(name, params, results);
  }

  tableIndex(name: string): number {
    const found = this.slots.get(name);
    if (found !== undefined) return found;
    const i = this.table.push(name) - 1;
    this.slots.set(name, i);
    return i;
  }

  /** The handle is the combined function index, including all imports. */
  declare(name: string, params: MidType[], results: MidType[]): number {
    if (!this.sigs.has(name)) {
      this.sigs.set(name, { params, results });
      this.indices.set(name, this.order.length);
      this.order.push(name);
    }
    return this.index(name);
  }

  has(name: string): boolean { return this.sigs.has(name); }
  sig(name: string): Signature { return this.sigs.get(name)!; }
  index(name: string): number {
    const i = this.indices.get(name);
    if (i === undefined) throw new Error(`no function ${name}`);
    return i;
  }

  define(index: number, body: (builder: AnyBuilder, ...args: AnyValue[]) => void, dest = this.ir): void {
    const name = this.order[index];
    const { params, results } = this.sig(name);
    const fn = dest.fn(name, params.map(() => null), (b, ...args) => body(b as AnyBuilder, ...args));
    Object.assign(fn.meta, { index, params, results, locals: [] });
  }

  exportFunction(name: string, index: number): void {
    this.exports.push({ name, kind: 'func', index });
  }

  /** A streaming compiler can request the interface before emitting the bodies. */
  describe(layout: Layout = this.layout): MidProgram & { names: string[] } {
    const names = [...this.order];
    const all = names.map(n => this.typeIndex(this.sig(n).params, this.sig(n).results));
    const module = describeModule(this.ir, {
      names, types: this.types, imports: this.imports.map((im, i) => ({ ...im, type: all[i] })),
      funcs: all.slice(this.imports.length), globals: layout.globals ?? [], mems: layout.mems ?? [],
      exports: [...this.exports, ...(layout.exports ?? [])],
      table: this.table.map(n => this.index(n)), datas: this.datas,
    });
    return { ir: this.ir, module, names, features: this.features };
  }

  finish(emitted?: ReadonlySet<string>): MidProgram & { names: string[] } {
    const defined = new Set(this.ir.fns.map(f => f.name));
    for (const n of this.order.slice(this.imports.length))
      if (!defined.has(n) && !emitted?.has(n)) throw new Error(`${n} is declared but not defined`);
    return this.describe();
  }
}

export const mid = { ...optimization, program: (options?: ProgramOptions) => new ProgramBuilder(options) };
