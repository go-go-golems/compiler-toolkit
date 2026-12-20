// plan.ts — where a program can stop, and what each stop must keep.
//
// A guest is a Mid program whose imports are requests to the outside: calling one stops the program until a reply
// arrives. `planStops` finds every call such a stop can be under, the values each one keeps, and what it waits for.
// Nothing is changed or run. The plan is made from the program's text (writeMid), which also gives the program its
// identity, so two machines that hold the same text agree on every site and every field.

import { createHash } from 'node:crypto';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Fn } from '@go-go-golems/compiler-toolkit';
import { WASM3, mid, readMid, remade, writeMid } from '@go-go-golems/ctk-mid';
import type { FuncType, MidPlan, MidProgram, ModuleMeta, NumType, WasmModule } from '@go-go-golems/ctk-mid';
import { lower } from './lower.ts';
import type { Guest } from './lower.ts';

type V = AnyValue;
type AnyFn = Fn<any>;

export const PAGE = 65536;
/** the pages below the guest's memory that frames are written to while it stops: 1 MB, so 43,690 callers that keep two
 * values each can be waiting. One more traps. Only what is written costs anything. */
export const AREA_PAGES = 16;

/** one value a frame keeps: its place in the program, its type, and the operation that made it */
export interface Field {
  name: string;
  type: NumType;
  of: string;
}
/** a call the program can be stopped in */
export interface Site {
  /** the function it is in and its number there: `outer#0` */
  name: string;
  fn: string;
  /** `request`: the call of an import, which stops; `call`: a call of a function that may have stopped */
  kind: 'request' | 'call';
  /** the import a request calls, `module.name` */
  op?: string;
  /** the functions whose frame may lie directly inside this one */
  calls: string[];
  /** the types of a request's arguments */
  sends: NumType[];
  keeps: Field[];
  /** the types of the results the call waits for */
  takes: NumType[];
  /** the types of what the function it is in returns to its caller */
  returns: NumType[];
}
/** an exported function, and the functions its outermost frame may belong to */
export interface Entry {
  name: string;
  fn: string;
  calls: string[];
  params: NumType[];
  results: NumType[];
}
/** what both ends of a move must agree on */
export interface Manifest {
  /** the hash of the program's text */
  program: string;
  entries: Entry[];
  sites: Site[];
  /** the size of the guest's memory, in pages */
  pages: number;
  /** the guest's mutable globals: their index and type */
  globals: { index: number; type: NumType }[];
}

/** a site of the analysed program, with its values */
export interface Stop {
  site: Site;
  call: V;
  keep: V[];
}
export interface Analysis {
  manifest: Manifest;
  stops: Stop[];
}

const NUM: ReadonlySet<string> = new Set<NumType>(['i32', 'i64', 'f32', 'f64']);
/** instructions that change state an image does not carry, or that this version cannot continue */
const REFUSED = new Map<string, string>([
  ['memory.grow', 'the memory must keep its size'],
  ...['table.set', 'table.grow', 'table.fill', 'table.copy', 'table.init', 'elem.drop'].map(k => [k, 'tables must not change'] as const),
  ...['memory.init', 'data.drop'].map(k => [k, 'passive data segments are not supported'] as const),
  ...['mem.check', 'mem.checks', 'mem.inbounds'].map(k => [k, 'the program has been legalized for a target: plan its stops before that'] as const),
  ...['exn.new', 'exn.pending', 'exn.raise', 'exn.clear', 'exn.match', 'exn.payload', 'exn.propagate'].map(k => [k, 'exceptions are not supported (a Wasm front end: translate with importsThrow: false)'] as const),
]);
const tail = (v: V) => v.kind === 'tail.call' || v.kind === 'tail.call_indirect';
const direct = (v: V) => v.kind === 'call' || v.kind === 'tail.call';
const indirect = (v: V) => v.kind === 'call_indirect' || v.kind === 'tail.call_indirect';
const sameType = (a: FuncType, b: FuncType) => a.params.join() === b.params.join() && a.results.join() === b.results.join();

/** the module-level state an image does not carry */
function moduleProblems(m: WasmModule): string[] {
  const out: string[] = [];
  for (const i of m.imports) if (i.desc.kind !== 'func') out.push(`import ${i.module}.${i.name}: only functions can be imported`);
  if (m.start !== null) out.push('a start function is not supported: export it and start there');
  if (m.mems.length > 1) out.push('more than one memory');
  if ((m.mems[0]?.limits.min ?? 0) + AREA_PAGES >= 65536) out.push('a memory of nearly 4 GB leaves no room for frames');
  if (m.datas.some(d => d.mode === 'passive') || m.elems.some(e => e.mode === 'passive')) out.push('passive segments are not supported');
  if (m.datas.some(d => d.offset!.length !== 1 || d.offset![0].op !== 'i32.const')) out.push('a data segment whose offset is not a constant');
  m.globals.forEach((g, i) => g.type.mutable && !NUM.has(g.type.type as string) && out.push(`global ${i} is a mutable ${String(g.type.type)}`));
  return out;
}

/** Find the sites of a program and what each keeps. Throws one error that lists everything the program may not have. */
export function analyse({ module, ir }: Pick<MidProgram, 'module' | 'ir'>, program: string): Analysis {
  const meta = ir.meta as ModuleMeta;
  const name = (i: number) => meta.fnNames[i];
  const fns = new Map((ir.fns as AnyFn[]).map(f => [f.meta.index as number, f]));
  const ops = module.imports.filter(i => i.desc.kind === 'func').map(i => `${i.module}.${i.name}`);
  const problems = moduleProblems(module);
  const all = (f: AnyFn) => f.values() as V[];

  // the functions whose address is taken: what an indirect call can reach
  const addressed = new Set<number>(module.elems.flatMap(e => e.init.flat()).filter(i => i.op === 'ref.func').map(i => i.x!));
  for (const f of fns.values())
    for (const v of all(f)) {
      if (REFUSED.has(v.kind)) problems.push(`${f.name}: ${v.kind}: ${REFUSED.get(v.kind)}`);
      if (v.kind === 'ref.func' || v.kind === 'func.addr') addressed.add(v.attrs.func);
      if (v.kind === 'tail.call' && v.attrs.func < meta.imports) problems.push(`${f.name}: a tail call of the import ${ops[v.attrs.func]}`);
    }
  for (const i of addressed) if (i < meta.imports) problems.push(`the import ${ops[i]} has its address taken`);
  ops.forEach((op, i) => [...meta.funcTypes[i].params, ...meta.funcTypes[i].results].some(t => !NUM.has(t as string)) && problems.push(`import ${op}: its type is not numeric`));

  // the functions that may stop, to a fixpoint: they call an import, or a function that may stop
  const stopping = new Set<number>();
  const targets = (v: V): number[] => direct(v) ? [v.attrs.func] : [...addressed].filter(i => i >= meta.imports && sameType(meta.funcTypes[i], meta.types[v.attrs.sig]));
  const stops = (v: V) => (direct(v) || indirect(v)) && targets(v).some(i => i < meta.imports || stopping.has(i));
  for (let before = -1; before !== stopping.size;) {
    before = stopping.size;
    for (const [i, f] of fns) if (!stopping.has(i) && all(f).some(stops)) stopping.add(i);
  }
  // a function that ends in a tail call leaves its caller waiting for the function it called
  const inside = (first: number[]): string[] => {
    const seen = new Set(first);
    for (const i of seen) for (const v of fns.has(i) ? all(fns.get(i)!) : []) if (tail(v)) for (const t of targets(v)) seen.add(t);
    return [...seen].filter(i => stopping.has(i)).sort((a, b) => a - b).map(name);
  };

  const found: Stop[] = [];
  for (const f of fns.values()) {
    const order = new Map<V, number>([...(f.params as V[]), ...all(f)].map((v, i) => [v, i]));
    const calls = all(f).filter(v => !tail(v) && stops(v));
    const across = tk.std.liveness(f, { coverage: 'all' }).across(new Set(calls));
    calls.forEach((call, k) => {
      const request = direct(call) && call.attrs.func < meta.imports;
      const keep = across.get(call)!.filter(v => !remade(v)).sort((a, b) => order.get(a)! - order.get(b)!);
      if ((f.meta.results as string[]).some(t => !NUM.has(t))) problems.push(`${f.name}: returns ${f.meta.results.join(', ')}`);
      for (const v of keep) if (!NUM.has(v.type)) problems.push(`${f.name}: ${v.ref} (${v.kind}) is a ${v.type} kept across ${call.ref}${v.type === 'ptr' ? ': legalize the program first' : ''}`);
      const site: Site = {
        name: `${f.name}#${k}`, fn: f.name, kind: request ? 'request' : 'call',
        ...(request ? { op: ops[call.attrs.func] } : {}),
        calls: request ? [] : inside(targets(call)),
        sends: request ? (call.args as V[]).map(a => a.type as NumType) : [],
        keeps: keep.map(v => ({ name: v.ref, type: v.type as NumType, of: v.kind })),
        takes: call.attrs.ty === '' ? [] : (call.attrs.ty as string).split(',') as NumType[],
        returns: f.meta.results as NumType[],
      };
      found.push({ site, call, keep });
    });
  }
  const entries = module.exports.filter(e => e.kind === 'func').map(e => {
    const { params, results } = meta.funcTypes[e.index] ?? { params: [], results: [] };
    if (e.index < meta.imports) problems.push(`export ${e.name} is an import`);
    if ([...params, ...results].some(t => !NUM.has(t as string))) problems.push(`export ${e.name}: its type is not numeric`);
    return { name: e.name, fn: name(e.index), calls: inside([e.index]), params: params as NumType[], results: results as NumType[] };
  });
  if (problems.length) throw new Error(`not a guest:\n  ${[...new Set(problems)].join('\n  ')}`);
  const globals = module.globals.flatMap((g, index) => g.type.mutable ? [{ index, type: g.type.type as NumType }] : []);
  return { manifest: { program, entries, sites: found.map(s => s.site), pages: module.mems[0]?.limits.min ?? 0, globals }, stops: found };
}

/** the name of a program: the hash of its text */
export const identity = (text: string): string => createHash('sha256').update(text).digest('hex');

/** The program a text describes, with its memory's size, which cannot change, as a constant. */
function read(text: string): Pick<MidProgram, 'module' | 'ir'> {
  const program = readMid(text);
  for (const fn of program.ir.fns as AnyFn[])
    for (const v of [...fn.values('memory.size')] as V[]) {
      v.replaceUses((fn.builder(v) as unknown as AnyBuilder)['i32.const'](program.module.mems[0].limits.min));
      v.erase();
    }
  return program;
}

/** Where a program can stop, what each stop keeps, and the program made able to. */
export class StopPlan {
  /** the program, as `writeMid` writes it: what another machine needs to make the same plan */
  readonly text: string;
  private readonly manifest: Manifest;

  constructor(text: string) {
    this.text = text;
    this.manifest = analyse(read(text), identity(text)).manifest;
  }
  /** The sites, their fields and the entries, as data. Nothing is lowered or run. */
  describe(): Manifest {
    return structuredClone(this.manifest);
  }
  /** One line per site, for a person. */
  help(): string {
    const line = (s: Site) => `${s.name}  ${s.kind === 'request' ? `requests ${s.op}(${s.sends.join(', ')})` : `calls ${s.calls.join(' or ')}`}`
      + `  keeps ${s.keeps.map(f => `${f.name}: ${f.type} (${f.of})`).join(', ') || 'nothing'}${s.takes.length ? `  waits for ${s.takes.join(', ')}` : ''}`;
    return [`program ${this.manifest.program.slice(0, 12)}, ${this.manifest.pages} pages, enters at ${this.manifest.entries.map(e => e.name).join(', ')}`, ...this.manifest.sites.map(line)].join('\n');
  }
  /** Make the program able to stop and continue at its sites, optimized by `optimize` (Mid's standard plan). */
  lower({ optimize = mid.standard }: { optimize?: MidPlan } = {}): Guest {
    const program = { ...read(this.text), features: WASM3 };
    return lower(program, analyse(program, this.manifest.program), optimize);
  }
}

/** Plan the stops of a program whose imports are requests, or of its text. The program itself is not changed. */
export const planStops = (program: Pick<MidProgram, 'module' | 'ir'> | string): StopPlan =>
  new StopPlan(typeof program === 'string' ? program : writeMid(program.module, program.ir));
