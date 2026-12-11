// results.ts — the one results format (README.md, "Results"), the machine it ran on, and its renderings: Markdown
// tables and CSV rows. One cell per workload × build × engine; its samples are one value per round.

import { readFileSync } from 'node:fs';
import { cpus, hostname, loadavg, release, totalmem } from 'node:os';
import { geomean, summarize } from './stats.ts';

export const SCHEMA = 'ctk-bench/1';

export interface Cell {
  /** `kernel/<name>` (apps/wasm/bench) or `<project>/<program>` (an apps/c/realworld workload) */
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
  /** engine-specific numbers: init_ns, instret, code_bytes, calls_ns of the last round … */
  detail?: Record<string, unknown>;
  /** a run merged from parts measured apart (combine with `parts`, a timed run in gated's items, CTK-043): the timed CPU
   * the cell ran on, or null when its samples come from parts on different CPUs (js/startup comes with every part) */
  cpu?: number | null;
}

export interface Round {
  round: number;
  started: string;
  seconds: number;
  /** the timed CPU's effective clock before the round (tools/uu/calib.c), when the run is a timed one */
  clock_mhz: number | null;
  /** busy % of the other reserved CPUs during the round, when the run is a timed one */
  interference: Record<string, number> | null;
  /** a round of one part of a merged run (combine with `parts`): its CPU and its workloads */
  cpu?: number | null;
  workloads?: string[];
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
  /** under tools/uu/timed.sh: the reserved CPU this ran on; a run merged from parts: every part's CPU (`cpus`), and
   * `cpu` only when they are one */
  timing: { timed: boolean; cpu: number | null; cpus?: number[] };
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

/** several results files as one: each cell's samples (and rounds) put together, the statistics recomputed; the detail
 * keys named in `perRound` (arrays of one value per round, as tools/bench-js's `run_ns`) are put together too, every
 * other detail is the first file's. Without `parts` the files are runs of the same selection, and their rounds add up.
 * With `parts` (CTK-043) they are parts of one run, the same rounds of different workloads measured apart (a timed run
 * in gated's items, each on a timing slot): the run has the parts' rounds, each round and each cell says its CPU, and a
 * cell in several parts (js/startup) has their samples together */
export function combine(all: Results[], opts: { perRound?: readonly string[]; parts?: boolean } = {}): Results {
  if (all.length === 1 && !opts.parts) return all[0]!;
  if (!all.length) throw new Error('combine: no results');
  const cells = new Map<string, Cell>();
  for (const r of all)
    for (const c0 of r.cells) {
      const c = opts.parts ? { ...c0, cpu: r.timing.cpu } : c0;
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
        const joined = (opts.perRound ?? []).flatMap(k => {
          const xs = [prev, c].map(x => x.detail?.[k]).filter((x): x is number[] => Array.isArray(x));
          return xs.length ? [[k, xs.flat()] as const] : [];
        });
        cells.set(key, {
          ...prev,
          ...(joined.length ? { detail: { ...prev.detail, ...Object.fromEntries(joined) } } : {}),
          samples: [...prev.samples, ...c.samples],
          ok: prev.ok && c.ok,
          ...(prev.error || c.error ? { error: prev.error ?? c.error } : {}),
          ...(opts.parts ? { cpu: prev.cpu === c.cpu ? c.cpu : null } : {}),
        });
      }
    }
  const first = all[0]!;
  if (opts.parts) {
    const cpus = uniq(all.map(r => r.timing.cpu).filter((x): x is number => x !== null));
    const byTime = [...all].sort((a, b) => a.started.localeCompare(b.started));
    return {
      ...first,
      started: byTime[0]!.started,
      finished: byTime.map(r => r.finished).filter((x): x is string => !!x).sort().pop(),
      machine: { ...first.machine, ...(byTime.at(-1)!.machine.loadavg_end ? { loadavg_end: byTime.at(-1)!.machine.loadavg_end } : {}) },
      config: { ...first.config, rounds: Math.max(...all.map(r => r.config.rounds)), workloads: uniq(all.flatMap(r => r.config.workloads)), builds: uniq(all.flatMap(r => r.config.builds)) },
      timing: { timed: all.every(r => r.timing.timed), cpu: cpus.length === 1 ? cpus[0]! : null, cpus },
      rounds: byTime.flatMap(r => r.rounds.map(x => ({ ...x, cpu: r.timing.cpu, workloads: r.config.workloads }))),
      cells: [...cells.values()].map(c => withSummary(c)),
    };
  }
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

/** a Markdown table: the first column left-aligned, the others right-aligned */
export function markdownTable(header: string[], rows: string[][]): string {
  return [`| ${header.join(' | ')} |`, `|---|${header.slice(1).map(() => '---:').join('|')}|`, ...rows.map(r => `| ${r.join(' | ')} |`)].join('\n');
}

/** a cell's median in ms (or Mcycles), `~` when noisy, `!` when wrong, `failed` when it has none */
export const fmtValue = (c: Cell): string => {
  if (c.median === null) return c.error ? 'failed' : '';
  const v = c.median / 1e6; // ns to ms, cycles to Mcycles
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(v >= 10 ? 1 : 2)}${c.noisy ? '~' : ''}${c.ok ? '' : '!'}`;
};

/** the Markdown report: what ran where (renderHeader), then per engine the medians and the ratios to the baseline
 * (renderTables) */
export function renderMarkdown(r: Results, opts: { baseline?: string } = {}): string {
  return [...renderHeader(r), ...renderTables(r, opts.baseline ?? r.config.baseline)].join('\n');
}

/** the report's first lines: the run, the machine, the timing, the tools, the checks, the legend */
export function renderHeader(r: Results): string[] {
  const m = r.machine;
  const L: string[] = [`# Benchmarks: ${r.label}`, ''];
  L.push(`- **Run:** ${r.started.slice(0, 16).replace('T', ' ')} UTC, commit ${r.commit ?? '?'}; ${r.config.rounds} round(s)` +
    (r.config.calls ? `, a kernel's sample being the median of ${r.config.calls} timed calls after ${r.config.warmup} untimed` : '') + '.');
  L.push(`- **Machine:** ${m.host}, ${m.cpu} (${m.arch}), ${m.threads} threads, ${m.memory_gib} GiB; ${m.os ?? '?'}, kernel ${m.kernel}; ` +
    `governor ${m.scaling_governor ?? '?'}; load ${m.loadavg_start.join(' ')}${m.loadavg_end ? ` → ${m.loadavg_end.join(' ')}` : ''}.`);
  const clocks = r.rounds.map(x => x.clock_mhz).filter((x): x is number => x !== null);
  const busy = r.rounds.flatMap(x => Object.values(x.interference ?? {}));
  const cpus = r.timing.cpus && r.timing.cpus.length > 1 ? `CPUs ${r.timing.cpus.join(', ')} (each workload on one; its cells' \`cpu\` in the JSON)` : `CPU ${r.timing.cpu}`;
  L.push(r.timing.timed
    ? `- **Timing:** tools/uu/timed.sh, ${cpus}; clock ${clocks.length ? `${Math.min(...clocks)}–${Math.max(...clocks)} MHz` : '?'} over the rounds; ` +
      `other reserved CPUs at most ${busy.length ? Math.max(...busy).toFixed(1) : '?'} % busy.`
    : '- **Timing:** not a timed run (no tools/uu/timed.sh): numbers for a look, not for a comparison.');
  L.push(`- **Tools:** ${Object.entries(r.tools).map(([k, v]) => `${k} ${v}`).join('; ')}.`);
  const bad = r.cells.filter(c => !c.ok);
  L.push(`- **Checks:** ${bad.length ? `**${bad.length} cell(s) failed**: ${bad.map(c => `${c.workload} ${c.build} ${c.engine}${c.error ? ` (${c.error})` : ''}`).join('; ')}` : `every cell's result equals its expected one`}.`);
  L.push('', '`~` marks a cell whose rounds spread over more than 10 % of its median, `!` one whose result was wrong.', '');
  return L;
}

/** per engine, a table of the medians and one of the ratios to `baseline` with their geometric mean */
export function renderTables(r: Results, baseline: string): string[] {
  const L: string[] = [];
  for (const engine of uniq(r.cells.map(c => c.engine))) {
    const cells = r.cells.filter(c => c.engine === engine);
    const workloads = uniq(cells.map(c => c.workload));
    const builds = uniq(cells.map(c => c.build));
    const unit = cells[0]!.unit === 'ns' ? 'ms' : 'Mcycles';
    const at = (w: string, b: string) => cells.find(c => c.workload === w && c.build === b);
    L.push(`## ${engine}: median ${unit}`, '');
    L.push(markdownTable(['workload', ...builds], workloads.map(w => [w, ...builds.map(b => { const c = at(w, b); return c ? fmtValue(c) : ''; })])), '');
    const others = builds.filter(b => b !== baseline);
    if (builds.includes(baseline) && others.length) {
      L.push(`## ${engine}: time relative to ${baseline} (lower is faster)`, '');
      const rows = workloads.map(w => [w, ...others.map(b => { const c = at(w, b); const x = c && ratio(r, c, baseline); return x ? x.toFixed(2) : ''; })]);
      const gm = others.map(b => geomean(workloads.map(w => { const c = at(w, b); return c && ratio(r, c, baseline); }).filter((x): x is number => !!x)));
      rows.push(['**geometric mean**', ...gm.map(g => (g ? `**${g.toFixed(3)}**` : ''))]);
      L.push(markdownTable(['workload', ...others], rows), '');
    }
  }
  return L;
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
