// Toolkit provenance and instrumentation shared by compiler workers. A frontend resolves its own source positions.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { Fn, Instrument, Module, TraceInstrument, Value } from '@go-go-golems/compiler-toolkit';
import type { CompileTrace, FnStep, IRLine, IRSnapshot, LineageResult, Stage, ValueId } from './adapter.ts';

type Location = (where: string) => string | undefined;

/** '*' traces every function up to this many; more is too much to keep (name them instead) */
export const TRACE_ALL_MAX = 400;

// ------------------------------------------------------------------ which value is which

const ids = new WeakMap<Value<any>, ValueId>();
let nextId = 1;

/** A clone records no creation. It prints as the value it copies, and is the same value to a reader. */
function copied(v: Value<any>): Value<any> | null {
  const [from] = v.origin();
  return from && from.ir === v.ir && from.id === v.id && !v.history()[0]?.startsWith('created by') ? from : null;
}

/** Origins are set when a value is built, so its identity can be kept. Origins are older: the recursion ends. */
export function identify(v: Value<any>): ValueId {
  const known = ids.get(v);
  if (known) return known;
  const base = copied(v);
  let id: ValueId;
  if (base) id = identify(base);
  else {
    const from = new Set<number>();
    for (const o of v.origin()) {
      const origin = identify(o);
      from.add(origin.id);
      origin.from?.forEach(x => from.add(x));
    }
    id = { id: nextId++, ...(from.size ? { from: [...from] } : {}) };
  }
  ids.set(v, id);
  return id;
}

// ------------------------------------------------------------------ printing IR

/** a function of any toolkit IR as lines, with each value's ref and source position, and its blocks */
export function printFunction(fn: Fn<any>, ir: string, location: Location = s => s, history = false): IRSnapshot {
  const lines: IRLine[] = [{ text: `fn ${fn.name}(${fn.params.map(p => p.ref).join(', ')}) {` }];
  const blocks: IRSnapshot['blocks'] = [];
  fn.blocks.forEach((b, k) => {
    blocks.push({ name: b.name, line: lines.length, succs: b.succs.map(s => s.name) });
    lines.push({ text: `  ${b.name}:`, block: k });
    for (const v of b.values()) {
      const line: IRLine = { text: `    ${String(v)}`, ref: v.ref, block: k, ...identify(v) };
      const doc = v.op.help({ value: v, revision: fn.revision, fn: fn.name });
      if (doc.summary) line.help = [doc.summary, doc.detail].filter(Boolean).join(' ');
      const loc = v.loc;
      if (loc) line.loc = location(loc.where);
      if (history) {
        line.lineage = valueLineage(v, fn.name);
        for (const row of line.lineage.rows) if (row.ir === 'source') {
          const where = location(row.how);
          if (where) {
            row.how = where;
            line.loc ??= where;
          }
        }
      }
      lines.push(line);
    }
  });
  lines.push({ text: '}' });
  return { fn: fn.name, ir, lines, blocks, params: fn.params.map(p => ({ ref: p.ref, ...identify(p) })) };
}

const snapshotText = (s: IRSnapshot): string => s.lines.map(l => l.text).join('\n');

// ------------------------------------------------------------------ the tracer

/**
 * The instruments of one compile or one output: the steps' times by group (self time, so they add up to the whole) and
 * the traced functions' IR after each step (tk.instruments.trace). `group` names a step's group; `irOf` labels a
 * function's IR by the module it is in (the lineage's key: 'mid', or a target's id).
 */
export class Tracer {
  declare stages: Map<string, Stage>;
  declare trace: TraceInstrument<IRSnapshot>;
  declare group: (step: string) => string;
  /** the values each snapshot printed, with how much of their history had happened */
  declare seen: WeakMap<IRSnapshot, Map<Value<any>, number>>;
  constructor(names: string[], group: (step: string) => string, irOf: (fn: Fn<any>) => string, location?: Location, history = false) {
    this.stages = new Map();
    this.group = group;
    this.seen = new WeakMap();
    const all = names.includes('*');
    const wanted = new Set(names);
    const seen = new Set<string>();
    // '*': every function, up to TRACE_ALL_MAX of them
    const traced = (fn: Fn<any>) => {
      if (!all) return wanted.has(fn.name);
      if (seen.has(fn.name)) return true;
      if (seen.size >= TRACE_ALL_MAX) return false;
      seen.add(fn.name);
      return true;
    };
    const print = (fn: Fn<any>) => {
      const snap = printFunction(fn, irOf(fn), location, history);
      this.seen.set(snap, new Map(fn.blocks.flatMap(b => b.values()).map(v => [v, v.history().length])));
      return snap;
    };
    this.trace = tk.instruments.trace({ fns: traced, print, same: (a, b) => snapshotText(a) === snapshotText(b) });
  }
  /** The history between two snapshots. An erased value's is final, so it can be read after the compile. */
  private events(before: IRSnapshot, after: IRSnapshot): Record<number, string[]> {
    const out: Record<number, string[]> = {};
    const a = this.seen.get(before)!;
    const b = this.seen.get(after)!;
    const add = (v: Value<any>, from: number, to?: number) => {
      const events = v.history().slice(from, to);
      if (events.length) out[identify(v).id] = events;
    };
    for (const [v, n] of a) if (b.has(v)) add(v, n, b.get(v)); else if (v.erased) add(v, n);
    for (const [v, n] of b) if (!a.has(v)) add(v, 0, n);
    return out;
  }
  /** the instruments to compile under */
  instruments(): Instrument[] {
    const timing: Instrument = {
      after: e => {
        const group = this.group(e.name);
        const key = `${group}\0${e.name}`;
        const s = this.stages.get(key);
        if (s) {
          s.ms += e.self;
          s.runs++;
        } else this.stages.set(key, { name: e.name, group, ms: e.self, runs: 1 });
      },
    };
    return [timing, this.trace];
  }
  result(): CompileTrace {
    const functions: Record<string, FnStep[]> = Object.create(null);
    const last = new Map<string, IRSnapshot>();
    for (const s of this.trace.steps) if (s.ir) {
      const before = last.get(s.fn);
      if (before) s.ir.events = this.events(before, s.ir);
      last.set(s.fn, s.ir);
    }
    for (const s of this.trace.steps)
      (functions[s.fn] ??= []).push({
        seq: s.seq,
        stage: s.pass,
        ...(s.slot === undefined ? {} : { occurrence: s.slot }),
        group: this.group(s.pass),
        changed: s.changed,
        ...(s.ir ? { ir: s.ir } : {}),
        ...(s.removed ? { removed: true } : {}),
      });
    return { stages: [...this.stages.values()], functions };
  }
}

export function lineage(mod: Module<any>, ir: string, fnName: string, ref: string): LineageResult {
  const fn = mod.fns.find(f => f.name === fnName);
  if (!fn) throw new Error(`${fnName} is not in the ${ir} IR`);
  const v = fn.blocks.flatMap(b => b.values()).find(x => x.ref === ref) ?? fn.params.find(x => x.ref === ref);
  if (!v) throw new Error(`${ref} is not in ${fnName}`);
  return valueLineage(v, fnName);
}

function valueLineage(v: Value<any>, fnName: string): LineageResult {
  return {
    ref: v.ref,
    fn: fnName,
    text: String(v),
    history: v.history(),
    rows: v.trace().rows.map(r => ({ ir: r.ir, text: r.text, how: r.how })),
    uses: v.uses.map(u => u.ref),
    args: v.args.map(a => a.ref),
  } satisfies LineageResult;
}

/** Record the outer occurrence even if it contains function passes or a fixed point.
 * Both observations use the same working values, so erasures retain their history. */
export function capturePass(module: Module<any>, run: () => boolean, names: string[], group: string, locate: Location): CompileTrace {
  const tracer = new Tracer(names, () => group, () => group, locate, true);
  const boundary = { name: 'output', kind: 'module' as const, depth: 0, parent: null, target: module };
  tracer.trace.before!(boundary);
  const start = performance.now();
  const changed = run();
  const ms = performance.now() - start;
  tracer.trace.after!({ ...boundary, ms, self: ms, changed, result: module });
  return { ...tracer.result(), stages: [{ name: 'output', group, ms, runs: 1 }] };
}

/** Prefix records are immutable. Only charge time for newly executed occurrences. */
export function replayTrace(steps: readonly { slot: string; name: string; trace: CompileTrace }[], reused: number): CompileTrace {
  const functions: CompileTrace['functions'] = Object.create(null);
  const stages: Stage[] = [];
  for (const [index, { slot, name, trace }] of steps.entries()) {
    if (index >= reused) for (const stage of trace.stages) stages.push({ ...stage, name });
    for (const [fn, part] of Object.entries(trace.functions)) {
      const out = functions[fn] ??= [];
      for (const step of part) {
        if (step.stage === 'input') {
          if (!out.length) out.push({ ...step, seq: 0 });
        } else out.push({ ...step, seq: out.length, stage: name, occurrence: slot });
      }
    }
  }
  return { stages, functions };
}
