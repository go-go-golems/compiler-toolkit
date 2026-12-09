// results.ts — the one results format (README.md, "Results"), the machine it ran on, and its renderings: Markdown
// tables and CSV rows. One cell per workload × build × engine; its samples are one value per round.

import { readFileSync } from 'node:fs';
import { cpus, hostname, loadavg, release, totalmem } from 'node:os';
import { geomean, median, summarize } from './stats.ts';

export const SCHEMA = 'ctk-bench/1';

export interface Cell {
  /** `kernel/<name>` (apps/wasm/bench), `<project>/<program>` (an apps/c/realworld workload) or `js/<name>` (js.ts) */
  workload: string;
  build: string;
  /** `host` (this machine, wall clock) or `p4model` (packages/rv32's P4 cycle model) */
  engine: string;
  /** what a sample counts: nanoseconds or model cycles */
  unit: 'ns' | 'cycles';
  /** a kernel's argument of bench_run */
  n: number | null;
  /** one per round: a kernel's median call time in that round's process, a program's wall time, the model's cycles */
  samples: number[];
  median: number | null;
  min: number | null;
  max: number | null;
  /** (max - min) / median over the rounds */
  spread: number | null;
  /** spread above 10 % */
  noisy: boolean;
  /** the result the run printed: a kernel's checksum, a program's verdict */
  checksum: string | null;
  /** what it must equal: the baseline build's checksum (kernels) or `pass` (programs) */
  expected: string | null;
  ok: boolean;
  error?: string;
  /** engine-specific numbers: init_ns, instret, code_bytes, calls_ns of the last round, a JS cell's run_ns (one per
   * round: the program's time inside its process, js.ts) … */
  detail?: Record<string, number | string | number[]>;
}

export interface Round {
  round: number;
  started: string;
  seconds: number;
  /** the timed CPU's effective clock before the round (tools/uu/calib.c), when the run is a timed one */
  clock_mhz: number | null;
  /** busy % of the other reserved CPUs during the round, when the run is a timed one */
  interference: Record<string, number> | null;
}

export interface Machine {
  host: string;
  arch: string;
  cpu: string;
  threads: number;
  memory_gib: number;
  os: string | null;
  kernel: string;
  scaling_driver: string | null;
  scaling_governor: string | null;
  loadavg_start: number[];
  loadavg_end?: number[];
}

export interface Results {
  schema: typeof SCHEMA;
  label: string;
  started: string;
  finished?: string;
  /** CTK_COMMIT, else the repository's HEAD (with + when the tree has changes) */
  commit: string | null;
  machine: Machine;
  tools: Record<string, string>;
  config: {
    rounds: number;
    /** timed calls per kernel process (their median is the round's sample), and untimed calls before them */
    calls: number;
    warmup: number;
    /** the build ratios are taken against */
    baseline: string;
    workloads: string[];
    builds: string[];
    engines: string[];
  };
  /** under tools/uu/timed.sh: the reserved CPU this ran on */
  timing: { timed: boolean; cpu: number | null };
  rounds: Round[];
  cells: Cell[];
}

const readMaybe = (path: string): string | null => {
  try {
    return readFileSync(path, 'utf8').trim();
  } catch {
    return null;
  }
};

export function machineInfo(): Machine {
  const cpuinfo = readMaybe('/proc/cpuinfo') ?? '';
  const freq = '/sys/devices/system/cpu/cpu0/cpufreq';
  return {
    host: hostname(),
    arch: process.arch,
    cpu: /^model name\s*:\s*(.*)$/m.exec(cpuinfo)?.[1] ?? cpus()[0]?.model ?? 'unknown',
    threads: cpus().length,
    memory_gib: Math.round(totalmem() / 2 ** 30),
    os: /^PRETTY_NAME="?([^"\n]*)"?$/m.exec(readMaybe('/etc/os-release') ?? '')?.[1] ?? null,
    kernel: release(),
    scaling_driver: readMaybe(`${freq}/scaling_driver`),
    scaling_governor: readMaybe(`${freq}/scaling_governor`),
    loadavg_start: loadavg().map(x => Math.round(x * 100) / 100),
  };
}

/** a cell's statistics from its samples */
export function withSummary(c: Omit<Cell, 'median' | 'min' | 'max' | 'spread' | 'noisy'>): Cell {
  if (!c.samples.length) return { ...c, median: null, min: null, max: null, spread: null, noisy: false };
  return { ...c, ...summarize(c.samples) };
}

/** several results files as one: each cell's samples (and rounds) put together, the statistics recomputed */
export function combine(all: Results[]): Results {
  if (all.length === 1) return all[0]!;
  const cells = new Map<string, Cell>();
  for (const r of all)
    for (const c of r.cells) {
      const key = `${c.workload}\t${c.build}\t${c.engine}`;
      const prev = cells.get(key);
      if (!prev) cells.set(key, { ...c, samples: [...c.samples] });
      else {
        // only the same work with the same result is one cell: another n (P4-model runs with another --div) or unit
        // would mix amounts of work in one median, and another checksum is a disagreement to show, not to hide
        for (const f of ['n', 'unit', 'checksum', 'expected'] as const) {
          const [x, y] = [prev[f], c[f]];
          if (x !== y && (f === 'n' || f === 'unit' || (x !== null && y !== null)))
            throw new Error(`combine: ${c.workload} ${c.build} ${c.engine}: ${f} is ${String(x)} in one file and ${String(y)} in another`);
        }
        const runs = [prev, c].map(x => x.detail?.['run_ns']).filter((x): x is number[] => Array.isArray(x));
        cells.set(key, {
          ...prev,
          ...(runs.length ? { detail: { ...prev.detail, run_ns: runs.flat() } } : {}),
          samples: [...prev.samples, ...c.samples],
          ok: prev.ok && c.ok,
          ...(prev.error || c.error ? { error: prev.error ?? c.error } : {}),
        });
      }
    }
  const first = all[0]!;
  return {
    ...first,
    label: all.map(r => r.label).join(' + '),
    finished: all[all.length - 1]!.finished,
    config: { ...first.config, rounds: all.reduce((n, r) => n + r.config.rounds, 0) },
    rounds: all.flatMap(r => r.rounds),
    cells: [...cells.values()].map(c => withSummary(c)),
  };
}

const uniq = <T>(xs: T[]): T[] => [...new Set(xs)];

/** the median of `build` over the median of the baseline on the same workload and engine */
export function ratio(r: Results, c: Cell, baseline = r.config.baseline): number | null {
  const b = r.cells.find(x => x.workload === c.workload && x.engine === c.engine && x.build === baseline);
  return c.median !== null && b?.median ? c.median / b.median : null;
}

function table(header: string[], rows: string[][]): string {
  return [`| ${header.join(' | ')} |`, `|---|${header.slice(1).map(() => '---:').join('|')}|`, ...rows.map(r => `| ${r.join(' | ')} |`)].join('\n');
}

const fmtValue = (c: Cell): string => {
  if (c.median === null) return c.error ? 'failed' : '';
  const v = c.median / 1e6; // ns to ms, cycles to Mcycles
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(v >= 10 ? 1 : 2)}${c.noisy ? '~' : ''}${c.ok ? '' : '!'}`;
};

/** the Markdown report: what ran where, then per engine the medians and the ratios to the baseline */
export function renderMarkdown(r: Results, opts: { baseline?: string } = {}): string {
  const baseline = opts.baseline ?? r.config.baseline;
  const m = r.machine;
  const L: string[] = [`# Benchmarks: ${r.label}`, ''];
  L.push(`- **Run:** ${r.started.slice(0, 16).replace('T', ' ')} UTC, commit ${r.commit ?? '?'}; ${r.config.rounds} round(s)` +
    (r.config.calls ? `, a kernel's sample being the median of ${r.config.calls} timed calls after ${r.config.warmup} untimed` : '') + '.');
  L.push(`- **Machine:** ${m.host}, ${m.cpu} (${m.arch}), ${m.threads} threads, ${m.memory_gib} GiB; ${m.os ?? '?'}, kernel ${m.kernel}; ` +
    `governor ${m.scaling_governor ?? '?'}; load ${m.loadavg_start.join(' ')}${m.loadavg_end ? ` → ${m.loadavg_end.join(' ')}` : ''}.`);
  const clocks = r.rounds.map(x => x.clock_mhz).filter((x): x is number => x !== null);
  const busy = r.rounds.flatMap(x => Object.values(x.interference ?? {}));
  L.push(r.timing.timed
    ? `- **Timing:** tools/uu/timed.sh, CPU ${r.timing.cpu}; clock ${clocks.length ? `${Math.min(...clocks)}–${Math.max(...clocks)} MHz` : '?'} over the rounds; ` +
      `other reserved CPUs at most ${busy.length ? Math.max(...busy).toFixed(1) : '?'} % busy.`
    : '- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.');
  L.push(`- **Tools:** ${Object.entries(r.tools).map(([k, v]) => `${k} ${v}`).join('; ')}.`);
  const bad = r.cells.filter(c => !c.ok);
  L.push(`- **Checks:** ${bad.length ? `**${bad.length} cell(s) failed**: ${bad.map(c => `${c.workload} ${c.build} ${c.engine}${c.error ? ` (${c.error})` : ''}`).join('; ')}` : `every cell's result equals its expected one`}.`);
  L.push('', '`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.', '');
  for (const engine of uniq(r.cells.filter(c => !isJs(c)).map(c => c.engine))) {
    const cells = r.cells.filter(c => c.engine === engine && !isJs(c));
    const workloads = uniq(cells.map(c => c.workload));
    const builds = uniq(cells.map(c => c.build));
    const unit = cells[0]!.unit === 'ns' ? 'ms' : 'Mcycles';
    const at = (w: string, b: string) => cells.find(c => c.workload === w && c.build === b);
    L.push(`## ${engine}: median ${unit}`, '');
    L.push(table(['workload', ...builds], workloads.map(w => [w, ...builds.map(b => { const c = at(w, b); return c ? fmtValue(c) : ''; })])), '');
    const others = builds.filter(b => b !== baseline);
    if (builds.includes(baseline) && others.length) {
      L.push(`## ${engine}: time relative to ${baseline} (lower is faster)`, '');
      const rows = workloads.map(w => [w, ...others.map(b => { const c = at(w, b); const x = c && ratio(r, c, baseline); return x ? x.toFixed(2) : ''; })]);
      const gm = others.map(b => geomean(workloads.map(w => { const c = at(w, b); return c && ratio(r, c, baseline); }).filter((x): x is number => !!x)));
      rows.push(['**geometric mean**', ...gm.map(g => (g ? `**${g.toFixed(3)}**` : ''))]);
      L.push(table(['workload', ...others], rows), '');
    }
  }
  L.push(...renderJs(r));
  return L.join('\n');
}

// ------------------------------------------------------------------ the JS workloads (js.ts, CTK-JS-008)

const isJs = (c: Cell): boolean => c.workload.startsWith('js/');
/** the builds a JS run's ratios are taken against: V8's baseline tier, and node with all of them */
export const JS_REFERENCES = ['node-sparkplug', 'node'] as const;

/**
 * A JS cell's run time (ns): the program's work, without its process's startup. A build's time of a program is the
 * median of what its runner measured inside the process (`detail.run_ns`: node's compilation and run, Wasm's
 * compilation, instantiation and run, the interpreter's run), else of its wall time (the native build); the run time is
 * that less the same of the build's `js/startup`, the empty program (what remains there is the first console.log, and
 * for node under other flags than its defaults the internal code its code cache then does not hold). A cell that ran
 * at a smaller n than the workload's `node` cell (the interpreter) is scaled to that n: every JS kernel is n
 * repetitions of one unit of work. Null for js/startup, and without a startup cell.
 */
export function jsRunTime(r: Results, c: Cell): { ns: number; scaled: boolean } | null {
  if (!isJs(c) || c.workload === 'js/startup') return null;
  const own = (x: Cell): number | null => {
    const runs = x.detail?.['run_ns'];
    return Array.isArray(runs) && runs.length ? median(runs) : x.median;
  };
  const s = r.cells.find(x => x.workload === 'js/startup' && x.build === c.build && x.engine === c.engine && x.ok);
  const t = own(c);
  const t0 = s ? own(s) : null;
  if (t === null || t0 === null) return null;
  const ns = Math.max(0, t - t0);
  const ref = r.cells.find(x => x.workload === c.workload && x.engine === c.engine && x.build === 'node')?.n ?? c.n;
  const scaled = ref !== null && c.n !== null && c.n > 0 && ref !== c.n;
  return { ns: scaled ? (ns * ref!) / c.n! : ns, scaled };
}

/** the JS section of the Markdown report: wall times, run times, and run-time ratios to JS_REFERENCES */
function renderJs(r: Results): string[] {
  const cells = r.cells.filter(isJs);
  if (!cells.length) return [];
  const L: string[] = [];
  const workloads = uniq(cells.map(c => c.workload));
  const kernels = workloads.filter(w => w !== 'js/startup');
  const builds = uniq(cells.map(c => c.build));
  const at = (w: string, b: string) => cells.find(c => c.workload === w && c.build === b);
  const ms = (ns: number) => { const v = ns / 1e6; return v >= 100 ? v.toFixed(0) : v.toFixed(v >= 10 ? 1 : 2); };
  const run = (w: string, b: string) => { const c = at(w, b); return c && c.ok ? jsRunTime(r, c) : null; };
  L.push('## JS: wall time of a process, median ms (startup included)', '');
  L.push(table(['workload', ...builds], workloads.map(w => [w, ...builds.map(b => { const c = at(w, b); return c ? fmtValue(c) : ''; })])), '');
  L.push('## JS: run time, median ms (the time inside the process, or the native build\'s wall time, less the same of the build\'s js/startup; `*` scaled from a smaller n)', '');
  L.push(table(['workload', ...builds], kernels.map(w => [w, ...builds.map(b => { const x = run(w, b); return x ? `${ms(x.ns)}${x.scaled ? '*' : ''}` : ''; })])), '');
  for (const ref of JS_REFERENCES) {
    if (!builds.includes(ref)) continue;
    const others = builds.filter(b => b !== ref);
    L.push(`## JS: run time relative to ${ref} (lower is faster)`, '');
    const ratio = (w: string, b: string) => { const x = run(w, b); const y = run(w, ref); return x && y && y.ns ? x.ns / y.ns : null; };
    const rows = kernels.map(w => [w, ...others.map(b => { const x = ratio(w, b); return x ? x.toFixed(2) : ''; })]);
    const gm = others.map(b => geomean(kernels.map(w => ratio(w, b)).filter((x): x is number => !!x)));
    rows.push(['**geometric mean**', ...gm.map(g => (g ? `**${g.toFixed(3)}**` : ''))]);
    L.push(table(['workload', ...others], rows), '');
  }
  return L;
}

/** the JS cells as CSV, one row per cell (times in ms): the wall time, the time inside the process, the run time
 * (jsRunTime), the build's startup wall time, the run time's ratios to JS_REFERENCES; '' without JS cells */
export function renderJsCsv(r: Results): string {
  const cells = r.cells.filter(isJs);
  if (!cells.length) return '';
  const num = (v: number | null | undefined, d: number) => (v === null || v === undefined ? '' : String(Math.round(v * 10 ** d) / 10 ** d));
  const runOf = (w: string, b: string) => { const c = cells.find(x => x.workload === w && x.build === b); return c && c.ok ? jsRunTime(r, c) : null; };
  const rows = cells.map(c => {
    const runs = c.detail?.['run_ns'];
    const inside = Array.isArray(runs) && runs.length ? median(runs) : null;
    const x = runOf(c.workload, c.build);
    const startup = cells.find(s => s.workload === 'js/startup' && s.build === c.build)?.median;
    const ratios = JS_REFERENCES.map(ref => { const y = runOf(c.workload, ref); return x && y && y.ns ? num(x.ns / y.ns, 4) : ''; });
    const ms = (v: number | null | undefined) => num(v === null || v === undefined ? v : v / 1e6, 3);
    return [r.machine.host, r.machine.arch, c.workload, c.build, c.n ?? '', ms(c.median), ms(c.min), ms(c.max), ms(inside), ms(x?.ns), x?.scaled ?? false, ms(startup), ...ratios, c.noisy, c.ok].join(',');
  });
  return ['host,arch,workload,build,n,wall_ms,wall_min_ms,wall_max_ms,inside_ms,run_ms,run_scaled,startup_wall_ms,run_ratio_to_node_sparkplug,run_ratio_to_node,noisy,ok', ...rows].join('\n') + '\n';
}

/** one row per cell, with its ratio to the baseline */
export function renderCsv(r: Results, opts: { baseline?: string } = {}): string {
  const baseline = opts.baseline ?? r.config.baseline;
  const rows = r.cells.map(c => {
    const x = ratio(r, c, baseline);
    const num = (v: number | null, d: number) => (v === null ? '' : String(Math.round(v * 10 ** d) / 10 ** d));
    return [c.workload, c.build, c.engine, c.unit, c.n ?? '', num(c.median, 0), num(c.min, 0), num(c.max, 0), num(c.spread, 4), c.noisy, c.ok, num(x, 4)].join(',');
  });
  return ['workload,build,engine,unit,n,median,min,max,spread,noisy,ok,ratio_to_' + baseline, ...rows].join('\n') + '\n';
}
