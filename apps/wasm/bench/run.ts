// Runs the whole suite: builds it (build.ts), times every benchmark under every engine, checks that the checksums
// agree, and writes results/<date>-<host>.json and .md (the Markdown tables also go to stdout).
//
//   node apps/wasm/bench/run.ts [options]
//
//   --runs R             timed calls per engine (default 9)
//   --warmup W           untimed calls before them (default 1)
//   --interp-runs R      timed calls for wazero's interpreter, at the smaller n_interp (default 3)
//   --only a,b           a subset of the benchmarks
//   --engines a,b        a subset of: native, native-novec, wazero-compiler, wazero-compiler+simd, wazero-interpreter
//                        (default: all but wazero-compiler+simd; a list without wazero keeps --simd from adding it)
//   --extra NAME=DIR     also time DIR/<bench>.so with the native driver, as engine NAME (repeatable): this is how a
//                        compiler's output is measured (see README.md, "Plugging in a compiler")
//   --simd               also time the SIMD modules (<bench>.simd.wasm, built with -msimd128): wazero's compiler on
//                        them as engine wazero-compiler+simd, and DIR/<bench>.simd.so of each --extra as NAME+simd.
//                        Each +simd column then sits right of its scalar one in the tables
//   --out FILE.json      where to write (default results/<date>-<host>.json; never overwrites, adds -2, -3, ...)
//   --no-write           do not write results
//   --no-build           use out/ as it is
//   --render FILE.json   print the Markdown tables of an existing results file, and do nothing else
//
// Engines run one after another, never in parallel. Each time is the median of the timed calls.

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { cpus, homedir, hostname, loadavg, release, totalmem } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Benchmark, benchmarks } from './benchmarks.ts';
import {
  type ToolVersions,
  benchDir,
  build,
  findTools,
  nativeCflags,
  novecCflags,
  outDir,
  parseOnly,
  run,
  simdCflags,
  toolVersions,
  wasmCflags,
  wasmLdflags,
} from './build.ts';

/** One engine's timing of one benchmark: the JSON line that bench-native and bench-wazero print. */
export interface Timing {
  readonly name: string;
  readonly engine: string;
  readonly file: string;
  readonly n: number;
  readonly result: string;
  readonly checksum: string;
  readonly warmup: number;
  readonly runs: number;
  readonly times_ns: readonly number[];
  readonly median_ns: number;
  readonly min_ns: number;
  readonly max_ns: number;
  readonly compile_ns?: number;
  readonly instantiate_ns?: number;
  readonly init_ns?: number;
}

export interface BenchResult {
  readonly name: string;
  readonly exercises: string;
  readonly n: number;
  readonly n_interp: number;
  readonly result: string;
  readonly wasm_bytes: number;
  /** Engine name → timing at n (the interpreter's at n_interp). */
  readonly engines: Record<string, Timing>;
  /** Native at n_interp: the interpreter's checksum and ratio are taken against it. */
  readonly interp_reference?: Timing;
  readonly checksums_agree: boolean;
}

export interface Machine {
  readonly host: string;
  readonly cpu: string;
  readonly threads: number;
  readonly memory_gib: number;
  readonly os: string | null;
  readonly kernel: string;
  readonly scaling_driver: string | null;
  readonly scaling_governor: string | null;
  readonly energy_performance_preference: string | null;
  readonly intel_pstate_no_turbo: string | null;
  readonly loadavg_start: readonly number[];
  loadavg_end?: readonly number[];
}

export interface Results {
  readonly schema: 1;
  /** The local date the run started (the results file is named after it). */
  readonly date: string;
  readonly started: string;
  finished?: string;
  readonly machine: Machine;
  readonly tools: ToolVersions;
  readonly flags: {
    readonly wasm_cc: readonly string[];
    readonly wasm_ld: readonly string[];
    readonly native: readonly string[];
    readonly native_novec: readonly string[];
    readonly wasm_cc_simd?: readonly string[];
  };
  readonly config: { readonly runs: number; readonly warmup: number; readonly interp_runs: number };
  readonly benchmarks: BenchResult[];
}

export const builtinEngines = ['native', 'native-novec', 'wazero-compiler', 'wazero-compiler+simd', 'wazero-interpreter'] as const;
/** The engines a run times by default; --simd adds wazero-compiler+simd. */
export const defaultEngines: readonly string[] = builtinEngines.filter((e) => e !== 'wazero-compiler+simd');
/** The suffix of an engine that runs the SIMD module of each benchmark. */
export const SIMD_SUFFIX = '+simd';

function readMaybe(path: string): string | null {
  try {
    return readFileSync(path, 'utf8').trim();
  } catch {
    return null;
  }
}

export function machineInfo(): Machine {
  const cpuinfo = readMaybe('/proc/cpuinfo') ?? '';
  const osRelease = readMaybe('/etc/os-release') ?? '';
  const cpufreq = '/sys/devices/system/cpu/cpu0/cpufreq';
  return {
    host: hostname(),
    cpu: /^model name\s*:\s*(.*)$/m.exec(cpuinfo)?.[1] ?? cpus()[0]?.model ?? 'unknown',
    threads: cpus().length,
    memory_gib: Math.round(totalmem() / 2 ** 30),
    os: /^PRETTY_NAME="?([^"\n]*)"?$/m.exec(osRelease)?.[1] ?? null,
    kernel: release(),
    scaling_driver: readMaybe(`${cpufreq}/scaling_driver`),
    scaling_governor: readMaybe(`${cpufreq}/scaling_governor`),
    energy_performance_preference: readMaybe(`${cpufreq}/energy_performance_preference`),
    intel_pstate_no_turbo: readMaybe('/sys/devices/system/cpu/intel_pstate/no_turbo'),
    loadavg_start: loadavg().map((x) => Math.round(x * 100) / 100),
  };
}

/** Parses a driver's JSON line; the file is recorded relative to this directory, or with ~ for the home directory. */
function parseTiming(line: string): Timing {
  const t = JSON.parse(line) as Timing;
  const file = t.file.startsWith(benchDir + sep) ? relative(benchDir, t.file) : t.file.replace(homedir(), '~');
  return { ...t, file };
}

function timeNative(lib: string, n: number, runs: number, warmup: number, b: Benchmark, engine: string): Timing {
  const args = [lib, String(n), '--runs', String(runs), '--warmup', String(warmup)];
  args.push('--result', b.result, '--name', b.name, '--engine', engine);
  return parseTiming(run(join(outDir, 'bench-native'), args));
}

function timeWazero(b: Benchmark, kind: 'compiler' | 'interpreter', n: number, runs: number, warmup: number, simd = false): Timing {
  const args = ['-wasm', join(outDir, `${b.name}${simd ? '.simd' : ''}.wasm`), '-n', String(n), '-runs', String(runs)];
  args.push('-warmup', String(warmup), '-engine', kind, '-name', b.name);
  const t = parseTiming(run(join(outDir, 'bench-wazero'), args));
  return simd ? { ...t, engine: `wazero-${kind}${SIMD_SUFFIX}` } : t;
}

function localDate(d: Date): string {
  const pad = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const ms = (ns: number) => ns / 1e6;
const fmtMs = (ns: number) => (ms(ns) >= 100 ? ms(ns).toFixed(0) : ms(ns).toFixed(1));
const fmtRatio = (r: number | undefined) => (r === undefined ? '' : r.toFixed(2));
const geomean = (xs: readonly number[]) =>
  xs.length ? Math.exp(xs.reduce((s, x) => s + Math.log(x), 0) / xs.length) : undefined;

/** The engines present in the results, built-in ones first, in a stable order. */
function enginesOf(results: Results): string[] {
  const seen = new Set<string>();
  for (const b of results.benchmarks) for (const e of Object.keys(b.engines)) seen.add(e);
  const builtin: readonly string[] = builtinEngines;
  return [...builtin.filter((e) => seen.has(e)), ...[...seen].filter((e) => !builtin.includes(e)).sort()];
}

/** The time of `engine` relative to native: the interpreter against native at the same n_interp. */
function ratioToNative(b: BenchResult, engine: string): number | undefined {
  const t = b.engines[engine];
  if (!t) return undefined;
  const base = engine === 'wazero-interpreter' ? b.interp_reference : b.engines['native'];
  return base ? t.median_ns / base.median_ns : undefined;
}

/**
 * The time of `engine` relative to wazero's compiler on the same modules: a +simd engine against
 * wazero-compiler+simd, the others (and wazero-compiler+simd itself) against wazero-compiler on the scalar modules.
 */
function ratioToWazero(b: BenchResult, engine: string): number | undefined {
  const t = b.engines[engine];
  const simd = engine.endsWith(SIMD_SUFFIX) && engine !== 'wazero-compiler+simd';
  const base = b.engines[simd ? 'wazero-compiler+simd' : 'wazero-compiler'];
  return t && base && engine !== 'wazero-interpreter' ? t.median_ns / base.median_ns : undefined;
}

function table(header: readonly string[], align: readonly string[], rows: readonly (readonly string[])[]): string {
  const lines = [`| ${header.join(' | ')} |`, `|${align.map((a) => (a === 'r' ? '---:' : '---')).join('|')}|`];
  for (const r of rows) lines.push(`| ${r.join(' | ')} |`);
  return lines.join('\n');
}

/** The Markdown report: machine and tools, then times, ratios to native and ratios to wazero's compiler. */
export function renderMarkdown(results: Results): string {
  const m = results.machine;
  const t = results.tools;
  const c = results.config;
  const engines = enginesOf(results);
  const out: string[] = [];
  out.push(`# Benchmark results: ${results.date}, ${m.host}`, '');
  out.push(
    `- **Machine:** ${m.cpu}, ${m.threads} threads, ${m.memory_gib} GiB; ${m.os ?? 'unknown OS'}, kernel ${m.kernel}.`,
  );
  out.push(
    `- **CPU frequency:** driver ${m.scaling_driver ?? '?'}, governor ${m.scaling_governor ?? '?'}, ` +
      `EPP ${m.energy_performance_preference ?? '?'}, turbo ` +
      `${m.intel_pstate_no_turbo === null ? '?' : m.intel_pstate_no_turbo === '0' ? 'enabled' : 'disabled'}. ` +
      `Load average at start ${m.loadavg_start.join(' ')}` +
      (m.loadavg_end ? `, at end ${m.loadavg_end.join(' ')}.` : '.'),
  );
  const lld = t.rustLld.replace(/ \([/~].*$/, '');
  out.push(`- **Tools:** ${t.clang}; ${lld}; ${t.go}; wazero ${t.wazero}; node ${t.node}.`);
  out.push(
    `- **Method:** each time is the median of ${c.runs} timed calls of \`bench_run(n)\` after ${c.warmup} ` +
      `untimed warm-up call(s), in a fresh process per engine and benchmark; wazero's interpreter makes ` +
      `${c.interp_runs} timed calls at the smaller n_interp. Compilation and instantiation are not timed in the ` +
      `call times. Every engine's checksum agrees with native's: ` +
      `${results.benchmarks.every((b) => b.checksums_agree) ? 'yes' : '**NO**'}.`,
  );
  out.push('');

  const timeCols = engines.map((e) => (e === 'wazero-interpreter' ? 'wazero-interpreter*' : e));
  const hasCompile = engines.includes('wazero-compiler');
  out.push('## Times (median, ms)', '');
  out.push(
    table(
      ['benchmark', 'n', ...timeCols, ...(hasCompile ? ['wazero compile'] : [])],
      ['l', 'r', ...engines.map(() => 'r'), ...(hasCompile ? ['r'] : [])],
      results.benchmarks.map((b) => [
        b.name,
        String(b.n),
        ...engines.map((e) => {
          const timing = b.engines[e];
          if (!timing) return '';
          const scale = e === 'wazero-interpreter' ? b.n / b.n_interp : 1;
          return (scale !== 1 ? '≈' : '') + fmtMs(timing.median_ns * scale);
        }),
        ...(hasCompile ? [fmtMs(b.engines['wazero-compiler']?.compile_ns ?? Number.NaN)] : []),
      ]),
    ),
  );
  if (engines.includes('wazero-interpreter')) {
    out.push(
      '',
      '\\* The interpreter ran `bench_run(n_interp)`; its time is scaled by n / n_interp (work is linear in n).',
    );
  }
  out.push('');

  const vsNative = engines.filter((e) => e !== 'native');
  if (engines.includes('native') && vsNative.length) {
    out.push('## Time relative to native (lower is faster; 1.00 = native clang -O2)', '');
    const rows = results.benchmarks.map((b) => [b.name, ...vsNative.map((e) => fmtRatio(ratioToNative(b, e)))]);
    const gm = vsNative.map((e) =>
      fmtRatio(geomean(results.benchmarks.map((b) => ratioToNative(b, e)).filter((x) => x !== undefined))),
    );
    rows.push(['**geometric mean**', ...gm.map((g) => `**${g}**`)]);
    out.push(table(['benchmark', ...vsNative], ['l', ...vsNative.map(() => 'r')], rows));
    if (engines.includes('wazero-interpreter')) {
      out.push('', 'The interpreter is compared with native at the same n_interp.');
    }
    out.push('');
  }

  const vsWazero = engines.filter((e) => e !== 'wazero-compiler' && e !== 'wazero-interpreter');
  if (engines.includes('wazero-compiler') && vsWazero.length) {
    out.push("## Time relative to wazero's compiler (lower is faster; 1.00 = wazero)", '');
    const rows = results.benchmarks.map((b) => [b.name, ...vsWazero.map((e) => fmtRatio(ratioToWazero(b, e)))]);
    const gm = vsWazero.map((e) =>
      fmtRatio(geomean(results.benchmarks.map((b) => ratioToWazero(b, e)).filter((x) => x !== undefined))),
    );
    rows.push(['**geometric mean**', ...gm.map((g) => `**${g}**`)]);
    out.push(table(['benchmark', ...vsWazero], ['l', ...vsWazero.map(() => 'r')], rows));
    if (vsWazero.some((e) => e.endsWith(SIMD_SUFFIX)))
      out.push(
        '',
        'An engine named `+simd` runs the modules built with `-msimd128` and is compared with wazero-compiler+simd, ' +
          'wazero on the same modules; wazero-compiler+simd is compared with wazero on the scalar modules.',
      );
    out.push('');
  }
  return out.join('\n');
}

interface Options {
  runs: number;
  warmup: number;
  interpRuns: number;
  only?: string[];
  engines: string[];
  extras: Array<{ name: string; dir: string }>;
  simd: boolean;
  out?: string;
  write: boolean;
  build: boolean;
  render?: string;
}

export function parseArgs(argv: readonly string[]): Options {
  const opts: Options = {
    runs: 9,
    warmup: 1,
    interpRuns: 3,
    engines: [...defaultEngines],
    extras: [],
    simd: false,
    write: true,
    build: true,
  };
  const int = (v: string | undefined, flag: string) => {
    const x = Number(v);
    if (!Number.isInteger(x) || x < 0) throw new Error(`${flag} needs a non-negative integer`);
    return x;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = argv[i + 1];
    switch (a) {
      case '--runs': opts.runs = int(v, a); i++; break;
      case '--warmup': opts.warmup = int(v, a); i++; break;
      case '--interp-runs': opts.interpRuns = int(v, a); i++; break;
      case '--only': opts.only = parseOnly(['--only', v ?? '']); i++; break;
      case '--engines': {
        opts.engines = (v ?? '').split(',').filter(Boolean);
        const builtin: readonly string[] = builtinEngines;
        const bad = opts.engines.filter((e) => !builtin.includes(e));
        if (bad.length) throw new Error(`unknown engine(s): ${bad.join(', ')}`);
        i++;
        break;
      }
      case '--extra': {
        const m = /^([\w.-]+)=(.+)$/.exec(v ?? '');
        if (!m) throw new Error('--extra needs NAME=DIR');
        opts.extras.push({ name: m[1]!, dir: resolve(m[2]!) });
        i++;
        break;
      }
      case '--out': opts.out = resolve(v ?? ''); i++; break;
      case '--simd': opts.simd = true; break;
      case '--no-write': opts.write = false; break;
      case '--no-build': opts.build = false; break;
      case '--render': opts.render = resolve(v ?? ''); i++; break;
      default: throw new Error(`unknown option ${a}`);
    }
  }
  if (opts.runs < 1 || opts.interpRuns < 1) throw new Error('--runs and --interp-runs must be at least 1');
  // --simd adds wazero's SIMD column, unless --engines named a list without any wazero engine (timed runs have left out
  // wazero since 2026-12-06; the +simd modules of native and of every --extra are timed all the same)
  const noWazero = argv.includes('--engines') && !opts.engines.some((e) => e.startsWith('wazero'));
  if (opts.simd && !noWazero && !opts.engines.includes('wazero-compiler+simd')) {
    const i = opts.engines.indexOf('wazero-compiler');
    opts.engines.splice(i < 0 ? opts.engines.length : i + 1, 0, 'wazero-compiler+simd');
  }
  if (opts.extras.some((x) => x.name.endsWith(SIMD_SUFFIX))) throw new Error(`--extra: a name may not end with ${SIMD_SUFFIX}`);
  return opts;
}

/** A path that does not exist yet: base.json, else base-2.json, base-3.json, … */
function freshPath(base: string): string {
  if (!existsSync(base)) return base;
  for (let i = 2; ; i++) {
    const p = base.replace(/\.json$/, `-${i}.json`);
    if (!existsSync(p)) return p;
  }
}

export function runSuite(opts: Options): Results {
  const log = (line: string) => process.stderr.write(`${line}\n`);
  const versions = opts.build ? build({ only: opts.only, log }).versions : toolVersions(findTools());
  const selected = benchmarks.filter((b) => !opts.only || opts.only.includes(b.name));
  const started = new Date();
  const results: Results = {
    schema: 1,
    date: localDate(started),
    started: started.toISOString(),
    machine: machineInfo(),
    tools: { ...versions, rustLld: versions.rustLld.replace(homedir(), '~') },
    flags: {
      wasm_cc: wasmCflags,
      wasm_ld: wasmLdflags,
      native: nativeCflags,
      native_novec: novecCflags,
      ...(opts.engines.includes('wazero-compiler+simd') || opts.simd ? { wasm_cc_simd: simdCflags } : {}),
    },
    config: { runs: opts.runs, warmup: opts.warmup, interp_runs: opts.interpRuns },
    benchmarks: [],
  };
  for (const b of selected) {
    const engines: Record<string, Timing> = {};
    let reference: Timing | undefined;
    const note = (t: Timing) =>
      log(`${b.name.padEnd(13)} ${t.engine.padEnd(22)} n=${String(t.n).padEnd(10)} ` +
        `${fmtMs(t.median_ns).padStart(8)} ms  checksum ${t.checksum}`);
    const so = join(outDir, `${b.name}.so`);
    const novec = join(outDir, `${b.name}.novec.so`);
    for (const e of opts.engines) {
      let t: Timing;
      if (e === 'native') t = timeNative(so, b.n, opts.runs, opts.warmup, b, e);
      else if (e === 'native-novec') t = timeNative(novec, b.n, opts.runs, opts.warmup, b, e);
      else if (e === 'wazero-compiler') t = timeWazero(b, 'compiler', b.n, opts.runs, opts.warmup);
      else if (e === 'wazero-compiler+simd') t = timeWazero(b, 'compiler', b.n, opts.runs, opts.warmup, true);
      else {
        t = timeWazero(b, 'interpreter', b.nInterp, opts.interpRuns, opts.warmup);
        reference = timeNative(so, b.nInterp, opts.interpRuns, opts.warmup, b, 'native@n_interp');
        note(reference);
      }
      engines[e] = t;
      note(t);
    }
    const extras = opts.extras.flatMap((x) => [
      { name: x.name, lib: join(x.dir, `${b.name}.so`) },
      ...(opts.simd ? [{ name: `${x.name}${SIMD_SUFFIX}`, lib: join(x.dir, `${b.name}.simd.so`) }] : []),
    ]);
    for (const x of extras) {
      if (!existsSync(x.lib)) {
        log(`${b.name.padEnd(13)} ${x.name.padEnd(22)} (no ${x.lib})`);
        continue;
      }
      engines[x.name] = timeNative(x.lib, b.n, opts.runs, opts.warmup, b, x.name);
      note(engines[x.name]!);
    }
    const atN = Object.entries(engines).filter(([e]) => e !== 'wazero-interpreter').map(([, t]) => t.checksum);
    const interp = engines['wazero-interpreter'];
    const agree = atN.every((cs) => cs === atN[0]) && (!interp || interp.checksum === reference?.checksum);
    if (!agree) log(`${b.name}: CHECKSUMS DISAGREE`);
    results.benchmarks.push({
      name: b.name,
      exercises: b.exercises,
      n: b.n,
      n_interp: b.nInterp,
      result: b.result,
      wasm_bytes: statSync(join(outDir, `${b.name}.wasm`)).size,
      engines,
      ...(reference ? { interp_reference: reference } : {}),
      checksums_agree: agree,
    });
  }
  results.finished = new Date().toISOString();
  results.machine.loadavg_end = loadavg().map((x) => Math.round(x * 100) / 100);
  return results;
}

function main(argv: readonly string[]): number {
  const opts = parseArgs(argv);
  if (opts.render) {
    process.stdout.write(renderMarkdown(JSON.parse(readFileSync(opts.render, 'utf8')) as Results));
    return 0;
  }
  const results = runSuite(opts);
  const md = renderMarkdown(results);
  process.stdout.write(md);
  if (opts.write) {
    const dir = join(benchDir, 'results');
    mkdirSync(dir, { recursive: true });
    const name = `${results.date}-${results.machine.host}.json`;
    const json = freshPath(opts.out ?? join(dir, name));
    writeFileSync(json, `${JSON.stringify(results, null, 1)}\n`);
    writeFileSync(json.replace(/\.json$/, '.md'), md);
    process.stderr.write(`wrote ${json} and ${json.replace(/\.json$/, '.md')}\n`);
  }
  return results.benchmarks.every((b) => b.checksums_agree) ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
