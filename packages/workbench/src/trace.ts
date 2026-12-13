// Toolkit provenance and instrumentation shared by compiler workers. A frontend resolves its own source positions.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { Fn, Instrument, Module, TraceInstrument, Value } from '@go-go-golems/compiler-toolkit';
import type { CompileTrace, FnStep, IRLine, IRSnapshot, LineageResult, Stage } from './adapter.ts';

type Location = (where: string) => string | undefined;

/** '*' traces every function up to this many; more is too much to keep (name them instead) */
export const TRACE_ALL_MAX = 400;

// ------------------------------------------------------------------ printing IR

/** a function of any toolkit IR as lines, with each value's ref and source position, and its blocks */
export function printFunction(fn: Fn<any>, ir: string, location: Location = s => s, history = false): IRSnapshot {
  const lines: IRLine[] = [{ text: `fn ${fn.name}(${fn.params.map(p => p.ref).join(', ')}) {` }];
  const blocks: IRSnapshot['blocks'] = [];
  fn.blocks.forEach((b, k) => {
    blocks.push({ name: b.name, line: lines.length, succs: b.succs.map(s => s.name) });
    lines.push({ text: `  ${b.name}:`, block: k });
    for (const v of b.values()) {
      const line: IRLine = { text: `    ${String(v)}`, ref: v.ref, block: k };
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
  return { fn: fn.name, ir, lines, blocks };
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
  constructor(names: string[], group: (step: string) => string, irOf: (fn: Fn<any>) => string, location?: Location, history = false) {
    this.stages = new Map();
    this.group = group;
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
    this.trace = tk.instruments.trace({ fns: traced, print: fn => printFunction(fn, irOf(fn), location, history), same: (a, b) => snapshotText(a) === snapshotText(b) });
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
    for (const s of this.trace.steps)
      (functions[s.fn] ??= []).push({
        seq: s.seq,
        stage: s.pass,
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
