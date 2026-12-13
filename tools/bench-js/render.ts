// render.ts — the JS benchmarks' reports (CTK-JS-008; CTK-JS-016's programs): under tools/bench's common header, the
// wall times, the run times (the program's work without its process's startup), the run times' ratios to V8's baseline
// tier and to node with all its tiers with a geometric mean for the kernels and one for the real programs (never one
// over both), and what each compiled build's compile took and made; and the JS CSV, the form the benchmark dashboard
// takes.

import { fmtValue, markdownTable, renderHeader } from '@go-go-golems/ctk-bench/results';
import type { Cell, Results } from '@go-go-golems/ctk-bench/results';
import { geomean, median } from '@go-go-golems/ctk-bench/stats';
import { JS_WORKLOADS } from './js.ts';
import type { CompileRecord } from './js.ts';

const uniq = <T>(xs: T[]): T[] => [...new Set(xs)];
/** the builds a JS run's ratios are taken against: V8's baseline tier, and node with all of them */
export const JS_REFERENCES = ['node-sparkplug', 'node'] as const;
/** a workload's kind: a kernel, or a real program (CTK-JS-016); a workload the table no longer has is a kernel */
export const kindOf = (workload: string): 'kernel' | 'program' => JS_WORKLOADS.find(k => `js/${k.name}` === workload)?.kind ?? 'kernel';
/** the per-round detail of a JS cell (combine puts several files' together) */
export const PER_ROUND = ['run_ns'] as const;

/**
 * A JS cell's run time (ns): the program's work, without its process's startup. A build's time of a program is the
 * median of what its runner measured inside the process (`detail.run_ns`: node's compilation and run, Wasm's
 * compilation, instantiation and run, the interpreter's run), else of its wall time (the native build); the run time is
 * that less the same of the build's `js/startup`, the empty program (what remains there is the first console.log, and
 * for node under other flags than its defaults the internal code its code cache then does not hold). A cell that ran
 * at a smaller n than the workload's full size (the interpreter) is scaled to it: every JS kernel is n repetitions of one
 * unit of work (a program, N repetitions of its timed unit: its setup is scaled with it, an approximation). The full size is the largest n of the workload's other builds on the engine, or, when the run had
 * only the interpreter, the kernel table's n (PR #51 review: `--builds node-sparkplug,ign` has no `node` cell). Null for
 * js/startup, and without a startup cell.
 */
export function jsRunTime(r: Results, c: Cell): { ns: number; scaled: boolean } | null {
  if (c.workload === 'js/startup') return null;
  const own = (x: Cell): number | null => {
    const runs = x.detail?.['run_ns'];
    return Array.isArray(runs) && runs.length ? median(runs) : x.median;
  };
  const s = r.cells.find(x => x.workload === 'js/startup' && x.build === c.build && x.engine === c.engine && x.ok);
  const t = own(c);
  const t0 = s ? own(s) : null;
  if (t === null || t0 === null) return null;
  const ns = Math.max(0, t - t0);
  const full = r.cells.filter(x => x.workload === c.workload && x.engine === c.engine && x.build !== 'ign' && x.n !== null).map(x => x.n!);
  const ref = full.length ? Math.max(...full) : (JS_WORKLOADS.find(k => `js/${k.name}` === c.workload)?.n ?? c.n);
  const scaled = ref !== null && c.n !== null && c.n > 0 && ref !== c.n;
  return { ns: scaled ? (ns * ref!) / c.n! : ns, scaled };
}

/** the report: tools/bench's header, then the wall times, the run times, and the run times' ratios to JS_REFERENCES */
export function renderJsMarkdown(r: Results): string {
  const cells = r.cells;
  const L: string[] = renderHeader(r);
  const workloads = uniq(cells.map(c => c.workload));
  const kernels = workloads.filter(w => w !== 'js/startup');
  const builds = uniq(cells.map(c => c.build));
  const at = (w: string, b: string) => cells.find(c => c.workload === w && c.build === b);
  const ms = (ns: number) => { const v = ns / 1e6; return v >= 100 ? v.toFixed(0) : v.toFixed(v >= 10 ? 1 : 2); };
  const run = (w: string, b: string) => { const c = at(w, b); return c && c.ok ? jsRunTime(r, c) : null; };
  L.push('## JS: wall time of a process, median ms (startup included)', '');
  L.push(markdownTable(['workload', ...builds], workloads.map(w => [w, ...builds.map(b => { const c = at(w, b); return c ? fmtValue(c) : ''; })])), '');
  L.push('## JS: run time, median ms (the time inside the process, or the native build\'s wall time, less the same of the build\'s js/startup; `*` scaled from a smaller n)', '');
  L.push(markdownTable(['workload', ...builds], kernels.map(w => [w, ...builds.map(b => { const x = run(w, b); return x ? `${ms(x.ns)}${x.scaled ? '*' : ''}` : ''; })])), '');
  for (const ref of JS_REFERENCES) {
    if (!builds.includes(ref)) continue;
    const others = builds.filter(b => b !== ref);
    L.push(`## JS: run time relative to ${ref} (lower is faster)`, '');
    const ratio = (w: string, b: string) => { const x = run(w, b); const y = run(w, ref); return x && y && y.ns ? x.ns / y.ns : null; };
    const rows: string[][] = [];
    // a geometric mean per kind: the kernels and the real programs answer different questions (CTK-JS-016 §4)
    for (const kind of ['kernel', 'program'] as const) {
      const these = kernels.filter(w => kindOf(w) === kind);
      if (!these.length) continue;
      rows.push(...these.map(w => [w, ...others.map(b => { const x = ratio(w, b); return x ? x.toFixed(2) : ''; })]));
      const gm = others.map(b => geomean(these.map(w => ratio(w, b)).filter((x): x is number => !!x)));
      rows.push([`**geometric mean (${kind}s)**`, ...gm.map(g => (g ? `**${g.toFixed(3)}**` : ''))]);
    }
    L.push(markdownTable(['workload', ...others], rows), '');
  }
  const compiles = cells.filter(c => c.detail?.['compile']);
  if (compiles.length) {
    // the stages of every record, in the order a compile runs them
    const ORDER = ['compileWhole', 'optimizeMid', 'legalize', 'hoist', 'vectorize', 'unroll', 'retdup', 'checks', 'select', 'allocate', 'emit', 'cc'];
    const rec = (c: Cell) => c.detail!['compile'] as CompileRecord;
    const stages = ORDER.filter(k => compiles.some(c => rec(c).ms[k] !== undefined));
    L.push('## JS: compile time (ms per stage) and size of each compiled build (taken when it was built; reported, not gated)', '');
    L.push(markdownTable(['workload', 'build', ...stages, 'total', 'bytes', 'process peak KiB'], compiles.map(c => {
      const m = rec(c).ms;
      return [c.workload, c.build, ...stages.map(k => (m[k] === undefined ? '' : String(Math.round(m[k]!)))), String(Math.round(Object.values(m).reduce((a, b) => a + b, 0))), String(rec(c).bytes), String(rec(c).buildPeakKiB)];
    })), '');
  }
  // the collections each run of a program made, next to its run time (the Wasm build reports them: the module's gc_count)
  const gcs = cells.filter(c => c.ok && Array.isArray(c.detail?.['gc']) && (c.detail!['gc'] as number[]).length && kindOf(c.workload) === 'program');
  if (gcs.length) {
    L.push('## JS: collections per run of a program (the Wasm build: the same program and heap as native)', '');
    L.push(markdownTable(['workload', 'build', 'collections (median)', 'run time ms'], gcs.map(c => {
      const t = jsRunTime(r, c);
      return [c.workload, c.build, String(median(c.detail!['gc'] as number[])), t ? ms(t.ns) : ''];
    })), '');
  }
  return L.join('\n');
}

/** the JS cells as CSV, one row per cell (times in ms): the workload's kind, the wall time, the time inside the process, the run time
 * (jsRunTime), the build's startup wall time, the run time's ratios to JS_REFERENCES */
export function renderJsCsv(r: Results): string {
  const cells = r.cells;
  const num = (v: number | null | undefined, d: number) => (v === null || v === undefined ? '' : String(Math.round(v * 10 ** d) / 10 ** d));
  const runOf = (w: string, b: string) => { const c = cells.find(x => x.workload === w && x.build === b); return c && c.ok ? jsRunTime(r, c) : null; };
  const rows = cells.map(c => {
    const runs = c.detail?.['run_ns'];
    const inside = Array.isArray(runs) && runs.length ? median(runs) : null;
    const x = runOf(c.workload, c.build);
    const startup = cells.find(s => s.workload === 'js/startup' && s.build === c.build)?.median;
    const ratios = JS_REFERENCES.map(ref => { const y = runOf(c.workload, ref); return x && y && y.ns ? num(x.ns / y.ns, 4) : ''; });
    const ms = (v: number | null | undefined) => num(v === null || v === undefined ? v : v / 1e6, 3);
    return [r.machine.host, r.machine.arch, c.workload, kindOf(c.workload), c.build, c.n ?? '', ms(c.median), ms(c.min), ms(c.max), ms(inside), ms(x?.ns), x?.scaled ?? false, ms(startup), ...ratios, c.noisy, c.ok].join(',');
  });
  return ['host,arch,workload,kind,build,n,wall_ms,wall_min_ms,wall_max_ms,inside_ms,run_ms,run_scaled,startup_wall_ms,run_ratio_to_node_sparkplug,run_ratio_to_node,noisy,ok', ...rows].join('\n') + '\n';
}
