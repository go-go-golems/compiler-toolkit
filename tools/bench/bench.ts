// bench.ts — the benchmark runner: workloads × builds × engines, in rounds, into one results format (README.md).
//
//   node tools/bench/bench.ts build  [selection]            build what a run of the selection needs, and stop
//   node tools/bench/bench.ts run    [selection] [options]  build (unless --no-build), run, write FILE.json/.md/.csv
//   node tools/bench/bench.ts check  [selection]            each build once, one call, results against the baseline's:
//                                                           the correctness gate (tools/gate); nothing timed;
//                                                           --list-items prints its items and runs nothing
//   node tools/bench/bench.ts report FILE.json… [--baseline B] [--md FILE] [--csv FILE] [--js-csv FILE]
//                                                           the tables of results files; several: their rounds together
// selection:
//   --workloads LIST   kernels (default), programs, js, or names: kernel/fib or fib, coremark (a project), zlib/zbench,
//                      js/fib (a JS kernel, js.ts; js/startup comes with any)
//   --builds LIST      kernels: clang clang-novec gcc ours ours-checked ours-novec ours+simd ours-checked+simd ctkc
//                      ctkc-checked, and ours-rt ours-rt+simd ctkc-rt (the module round-tripped through mid first)
//                      (default: all but ours-novec, ctkc-checked and the -rt ones); programs: gcc clang ours ctkc;
//                      js: node node-sparkplug node-jitless ours ours-wasm ign (default: all)
//   --engines LIST     host (default), p4model (kernels; builds of a module)
//   --extra NAME=DIR   a kernel build of prebuilt objects DIR/<k>.so (another tree's compiler: `build --work DIR` there)
//   --work DIR         builds and results (default tools/bench/out)
// options:
//   --rounds R (default 3)  --calls C (timed calls per kernel process, default 9)  --warmup W (default 1)
//   --baseline B (default clang)  --label L  --out FILE.json (default WORK/results/<date>-<host>[-L].json)
//   --div D (p4model: n = P4 n / D, default 8)  --jobs J (p4model worker processes, default 4)  --offline
//
// check's items (tools/gate and gated, the job contract of apps/wasm's items.ts) are its cells, `<build>/<kernel>`
// (`ours/fib`; `<build>@<engine>/…` off the host, `<build>/<project>/<program>` for a program), keyed by the build as
// the gate's records are; GATED_ITEMS checks only those (the baseline's cells run too, for their checksums),
// GATED_RESULTS gets a line per cell as it is judged. A JS kernel's item is `<build>/js/<kernel>` (`ours-wasm/js/fib`).
//
// A round runs every cell once, workload by workload and build after build, so that drift touches every build alike;
// a cell's statistics are over its rounds. Timed runs belong on uu, under tools/uu/timed.sh (tools/bench/uu.sh does
// it all); a run records the clock and the interference of each round when timed.sh's environment says so.

import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { hostname, loadavg } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KERNEL_BUILDS, KERNELS, buildKernels, kernelTools, p4HostChecksum, runHost, runP4Model, soPath } from './kernels.ts';
import type { Extra } from './kernels.ts';
import { PROGRAM_BUILDS, buildPrograms, listPrograms, runProgram } from './programs.ts';
import type { Program } from './programs.ts';
import { JS_BUILDS, JS_KERNELS, buildJs, jsExpected, jsKernel, jsSize, jsTools, node22, runJs } from './js.ts';
import { SCHEMA, combine, machineInfo, renderCsv, renderJsCsv, renderMarkdown, withSummary } from './results.ts';
import { Items, printItems } from '@go-go-golems/ctk-wasm/items';
import type { Cell, Results, Round } from './results.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../..');
export const DEFAULT_KERNEL_BUILDS = ['clang', 'clang-novec', 'gcc', 'ours', 'ours-checked', 'ours+simd', 'ours-checked+simd', 'ctkc'];

export interface Options {
  cmd: string;
  kernels: string[];
  /** program workloads asked for (`<project>/<program>` or a project), or null for none */
  programs: string[] | null;
  /** JS kernels (js.ts), `startup` among them when there are any */
  js: string[];
  builds: string[] | null;
  engines: string[];
  extras: Extra[];
  work: string;
  rounds: number;
  calls: number;
  warmup: number;
  baseline: string;
  label: string;
  out: string | null;
  build: boolean;
  div: number;
  jobs: number;
  offline: boolean;
  files: string[];
  md: string | null;
  csv: string | null;
  jsCsv: string | null;
  /** check: the cells asked for, and where their lines go (GATED_ITEMS, GATED_RESULTS); null: every cell, no lines */
  items: Items | null;
  /** check: print the items and stop */
  listItems: boolean;
}

export function parseArgs(argv: readonly string[]): Options {
  const o: Options = {
    cmd: argv[0] ?? '', kernels: [], programs: null, js: [], builds: null, engines: ['host'], extras: [], work: join(HERE, 'out'),
    rounds: 3, calls: 9, warmup: 1, baseline: 'clang', label: '', out: null, build: true, div: 8, jobs: 4, offline: false,
    files: [], md: null, csv: null, jsCsv: null, items: null, listItems: false,
  };
  let workloads = ['kernels'];
  const int = (v: string | undefined, f: string, min: number) => {
    const x = Number(v);
    if (!Number.isInteger(x) || x < min) throw new Error(`${f} needs an integer of at least ${min}`);
    return x;
  };
  const list = (v: string | undefined) => (v ?? '').split(',').filter(Boolean);
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i]!;
    const v = argv[i + 1];
    const takes = () => { i++; return v; };
    switch (a) {
      case '--workloads': workloads = list(takes()); break;
      case '--builds': o.builds = list(takes()); break;
      case '--engines': o.engines = list(takes()); break;
      case '--extra': {
        const m = /^([\w.+-]+)=(.+)$/.exec(takes() ?? '');
        if (!m) throw new Error('--extra needs NAME=DIR');
        o.extras.push({ name: m[1]!, dir: resolve(m[2]!) });
        break;
      }
      case '--work': o.work = resolve(takes() ?? ''); break;
      case '--rounds': o.rounds = int(takes(), a, 1); break;
      case '--calls': o.calls = int(takes(), a, 1); break;
      case '--warmup': o.warmup = int(takes(), a, 0); break;
      case '--baseline': o.baseline = takes() ?? ''; break;
      case '--label': o.label = takes() ?? ''; break;
      case '--out': o.out = resolve(takes() ?? ''); break;
      case '--md': o.md = resolve(takes() ?? ''); break;
      case '--csv': o.csv = resolve(takes() ?? ''); break;
      case '--js-csv': o.jsCsv = resolve(takes() ?? ''); break;
      case '--list-items': o.listItems = true; break;
      case '--div': o.div = int(takes(), a, 1); break;
      case '--jobs': o.jobs = int(takes(), a, 1); break;
      case '--no-build': o.build = false; break;
      case '--offline': o.offline = true; break;
      default:
        if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
        o.files.push(resolve(a));
    }
  }
  const names = KERNELS.map(k => k.name);
  for (const w of workloads) {
    const k = w.replace(/^kernel\//, '');
    if (w === 'kernels') o.kernels.push(...names);
    else if (w === 'programs') o.programs = [];
    else if (w === 'js') o.js.push(...JS_KERNELS.map(j => j.name));
    else if (w.startsWith('js/')) o.js.push(jsKernel(w.slice(3)).name);
    else if (names.includes(k)) o.kernels.push(k);
    else (o.programs ??= []).push(w);
  }
  o.kernels = [...new Set(o.kernels)];
  // a JS run's startup program is what the native build's run time is taken less (js.ts), and a cell of each build
  o.js = o.js.length ? [...new Set([...o.js, 'startup'])].sort((a, b) => JS_KERNELS.findIndex(k => k.name === a) - JS_KERNELS.findIndex(k => k.name === b)) : [];
  for (const e of o.engines) if (e !== 'host' && e !== 'p4model') throw new Error(`unknown engine ${e} (host, p4model)`);
  for (const b of o.builds ?? []) {
    const known = b in KERNEL_BUILDS || (PROGRAM_BUILDS as readonly string[]).includes(b) || b in JS_BUILDS || o.extras.some(x => x.name === b);
    if (!known) throw new Error(`unknown build ${b}`);
  }
  if (o.cmd === 'check') Object.assign(o, { rounds: 1, calls: 1, warmup: 0 });
  return o;
}

/** the kernel builds of a run: the ones asked for (default: DEFAULT_KERNEL_BUILDS; check: all), the baseline first, every --extra last */
export function kernelBuilds(o: Options): string[] {
  const asked = o.builds ? o.builds.filter(b => b in KERNEL_BUILDS) : o.cmd === 'check' ? Object.keys(KERNEL_BUILDS) : DEFAULT_KERNEL_BUILDS;
  return [...new Set([...(o.baseline in KERNEL_BUILDS ? [o.baseline] : []), ...asked, ...o.extras.map(x => x.name)])];
}

export function programBuilds(o: Options): string[] {
  const asked = o.builds ? o.builds.filter(b => (PROGRAM_BUILDS as readonly string[]).includes(b)) : [...PROGRAM_BUILDS];
  return [...new Set([...((PROGRAM_BUILDS as readonly string[]).includes(o.baseline) ? [o.baseline] : []), ...asked])];
}

/** the JS builds of a run: the ones asked for, else all of them */
export function jsBuilds(o: Options): string[] {
  return o.builds ? o.builds.filter(b => b in JS_BUILDS) : Object.keys(JS_BUILDS);
}

function commit(): string | null {
  if (process.env['CTK_COMMIT']) return process.env['CTK_COMMIT'];
  try {
    const head = execFileSync('git', ['-C', REPO, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const dirty = execFileSync('git', ['-C', REPO, 'status', '--porcelain', '--', 'apps', 'packages', 'tools'], { encoding: 'utf8' }).trim();
    return head + (dirty ? '+' : '');
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ the timing context (tools/uu/timed.sh)

const timed = !!process.env['CTK_UU_TIMING'];
const reserved = (process.env['CTK_UU_RESERVED'] ?? '').split(/\s+/).filter(c => c && c !== process.env['CTK_UU_CPU']);

/** busy and total jiffies of the other reserved CPUs */
function jiffies(): Map<string, [number, number]> {
  const m = new Map<string, [number, number]>();
  for (const line of readFileSync('/proc/stat', 'utf8').split('\n')) {
    const f = line.split(/\s+/);
    const cpu = f[0]!.replace(/^cpu/, '');
    if (!reserved.includes(cpu)) continue;
    const x = f.slice(1).map(Number);
    const busy = x[0]! + x[1]! + x[2]! + x[5]! + x[6]! + x[7]!;
    m.set(cpu, [busy, busy + x[3]! + x[4]!]);
  }
  return m;
}

function clockMHz(): number | null {
  const calib = process.env['CTK_UU_CALIB'];
  if (!timed || !calib) return null;
  try {
    return Number(execFileSync(calib, { encoding: 'utf8' }).trim());
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ running

const log = (s: string) => process.stderr.write(`${s}\n`);

interface Work {
  workload: string;
  build: string;
  engine: string;
  unit: Cell['unit'];
  n: number | null;
  samples: number[];
  checksums: string[];
  /** what the checksums must equal, when it is not the baseline build's on the host */
  expected?: string;
  error?: string;
  detail?: Cell['detail'];
}

/** a check's record key of a build on an engine, and the item of a cell */
export const cellKey = (build: string, engine: string): string => `${build}${engine === 'host' ? '' : `@${engine}`}`;
export const cellItem = (build: string, engine: string, workload: string): string => `${cellKey(build, engine)}/${workload.replace(/^kernel\//, '')}`;

/** check's items: every kernel build × kernel, every program build × program asked for, on each engine */
export function checkItems(o: Options): string[] {
  const kb = o.kernels.length ? kernelBuilds(o) : [];
  const progs = o.programs === null ? [] : listPrograms().filter(w => !o.programs!.length || o.programs!.some(p => w === p || w.startsWith(`${p}/`)));
  const pb = progs.length ? programBuilds(o) : [];
  const jb = o.js.length ? jsBuilds(o) : [];
  return o.engines.flatMap(e => [
    ...o.kernels.flatMap(k => kb.filter(b => e === 'host' || KERNEL_BUILDS[b]?.module).map(b => cellItem(b, e, `kernel/${k}`))),
    ...(e === 'host' ? progs.flatMap(w => pb.map(b => cellItem(b, e, w))) : []),
    ...(e === 'host' ? o.js.flatMap(k => jb.map(b => cellItem(b, e, `js/${k}`))) : []),
  ]);
}

/** p4model cells in worker processes, `jobs` at a time (deterministic: one run each) */
async function p4model(o: Options, builds: string[]): Promise<Work[]> {
  const items = o.kernels.flatMap(k => builds.filter(b => KERNEL_BUILDS[b]?.module).map(b => ({ k, b })));
  const out: Work[] = [];
  const queue = [...items];
  const one = async (): Promise<void> => {
    const it = queue.shift();
    if (!it) return;
    const w: Work = { workload: `kernel/${it.k}`, build: it.b, engine: 'p4model', unit: 'cycles', n: null, samples: [], checksums: [] };
    out.push(w);
    await new Promise<void>(res => {
      const p = spawn(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', fileURLToPath(import.meta.url), 'p4model-worker', o.work, it.b, it.k, String(o.div)], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let s = '', e = '';
      p.stdout.on('data', d => (s += d));
      p.stderr.on('data', d => (e += d));
      p.on('close', code => {
        if (code !== 0) w.error = e.trim().split('\n').slice(-1)[0] ?? `exit ${code}`;
        else {
          const r = JSON.parse(s) as ReturnType<typeof runP4Model>;
          Object.assign(w, { n: r.n, samples: [r.cycles], checksums: [r.checksum], detail: { instret: r.instret, code_bytes: r.code_bytes } });
        }
        log(`p4model ${it.k} ${it.b}: ${w.error ?? `${(w.samples[0]! / 1e6).toFixed(2)} Mcycles`}`);
        res();
      });
    });
    return one();
  };
  await Promise.all(Array.from({ length: o.jobs }, one));
  // the reference: clang -O2 natively at the same P4 size and n
  for (const k of o.kernels) {
    const n = out.find(w => w.workload === `kernel/${k}` && w.n !== null)?.n;
    if (n === undefined || n === null) continue;
    const ref = p4HostChecksum(o.work, k, n);
    for (const w of out.filter(x => x.workload === `kernel/${k}`)) w.expected = ref;
  }
  return out;
}

interface Built {
  kb: string[];
  pb: string[];
  jb: string[];
  tools: Record<string, string>;
  progs: Program[];
}

/** build what the selection needs (kernels only with o.build; programs always: their run commands come from it) */
export async function buildAll(o: Options): Promise<Built> {
  const kb = o.kernels.length ? kernelBuilds(o) : [];
  const pb = o.programs ? programBuilds(o) : [];
  const own = kb.filter(b => !o.extras.some(x => x.name === b));
  const tools = !o.kernels.length ? {} : o.build ? buildKernels(o.work, own, o.kernels, log) : kernelTools();
  const progs = o.programs ? await buildPrograms(o.work, pb, o.programs, log, o.offline) : [];
  const jb = o.js.length ? jsBuilds(o) : [];
  if (jb.length) Object.assign(tools, o.build ? buildJs(o.work, o.js, jb, o.cmd === 'check', log) : jsTools());
  return { kb, pb, jb, tools, progs };
}

export async function runAll(o: Options, { kb, pb, jb, tools, progs }: Built): Promise<Results> {
  const host = o.engines.includes('host');
  const started = new Date();
  const machine = machineInfo();
  const work: Work[] = [];
  const cell = (workload: string, build: string, engine: string, unit: Cell['unit'], n: number | null) => {
    let w = work.find(x => x.workload === workload && x.build === build && x.engine === engine);
    if (!w) work.push((w = { workload, build, engine, unit, n, samples: [], checksums: [] }));
    return w;
  };
  const items = o.items ?? new Items();
  const wants = (build: string, engine: string, workload: string) => items.wants(cellItem(build, engine, workload));
  // expected results: a kernel's baseline checksum on the host, the native P4-size checksum on the model, a pass
  const judgeCell = (w: Work): Cell => {
    const base = work.find(x => x.workload === w.workload && x.engine === 'host' && x.build === o.baseline);
    const expected = w.expected ?? (w.workload.startsWith('kernel/') ? (base?.checksums[0] ?? null) : 'pass');
    const checksum = w.checksums[0] ?? null;
    const consistent = w.checksums.every(c => c === checksum);
    const ok = !w.error && checksum !== null && consistent && (expected === null || checksum === expected);
    return withSummary({
      workload: w.workload, build: w.build, engine: w.engine, unit: w.unit, n: w.n, samples: w.samples, checksum, expected, ok,
      ...(w.error ? { error: w.error } : !consistent ? { error: `results differ between rounds: ${[...new Set(w.checksums)].join(', ')}` } : {}),
      ...(w.detail ? { detail: w.detail } : {}),
    });
  };
  /** a check's line for a judged cell (once: Items keeps the first) */
  const emit = (c: Cell) => {
    if (o.cmd !== 'check') return;
    const ms = c.unit === 'ns' ? c.samples.reduce((a, b) => a + b, 0) / 1e6 : 0;
    items.record({ item: cellItem(c.build, c.engine, c.workload), key: cellKey(c.build, c.engine), outcome: c.ok ? 'pass' : 'fail', ms, ...(c.ok ? {} : { error: c.error ?? `${c.checksum}, expected ${c.expected}` }) });
  };
  const rounds: Round[] = [];
  const node = jb.length ? node22() : '';
  if (host && (o.kernels.length || progs.length || jb.length))
    for (let r = 1; r <= o.rounds; r++) {
      const t0 = Date.now();
      const clock_mhz = clockMHz();
      const j0 = jiffies();
      log(`== round ${r} of ${o.rounds}${clock_mhz ? ` (cpu at ${clock_mhz} MHz)` : ''}`);
      for (const k of o.kernels) {
        const n = KERNELS.find(x => x.name === k)!.n;
        for (const b of kb) {
          if (b !== o.baseline && !wants(b, 'host', `kernel/${k}`)) continue;
          const w = cell(`kernel/${k}`, b, 'host', 'ns', n);
          if (w.error) continue;
          try {
            const h = runHost(o.work, soPath(o.work, b, k, o.extras), k, o.calls, o.warmup);
            w.samples.push(h.median_ns);
            w.checksums.push(h.checksum);
            w.detail = { ...(h.init_ns !== undefined ? { init_ns: h.init_ns } : {}), calls_ns: h.times_ns };
            log(`${k.padEnd(13)} ${b.padEnd(18)} ${(h.median_ns / 1e6).toFixed(1).padStart(8)} ms  ${h.checksum}`);
          } catch (e) {
            w.error = String((e as { stderr?: string }).stderr || (e as Error).message).trim().split('\n')[0];
            log(`${k} ${b}: ${w.error}`);
          }
        }
        // the kernel's cells are judged once its last round ran (the baseline's first)
        if (r === o.rounds) for (const w of work.filter(x => x.workload === `kernel/${k}` && x.engine === 'host')) emit(judgeCell(w));
      }
      for (const P of progs)
        for (const b of pb) {
          if (b !== o.baseline && !wants(b, 'host', P.workload)) continue;
          const w = cell(P.workload, b, 'host', 'ns', null);
          if (w.error) continue;
          const res = await runProgram(o.work, P, b);
          if ('error' in res) w.error = res.error;
          else {
            w.samples.push(res.ns);
            w.checksums.push('pass');
          }
          log(`${P.workload} ${b}: ${'error' in res ? res.error : `${(res.ns / 1e6).toFixed(1)} ms`}`);
        }
      for (const k of o.js)
        for (const b of jb) {
          if (!wants(b, 'host', `js/${k}`)) continue;
          const n = jsSize(jsKernel(k), b, o.cmd === 'check');
          const w = cell(`js/${k}`, b, 'host', 'ns', n);
          if (w.error) continue;
          try {
            w.expected ??= jsExpected(o.work, k, n);
            const res = runJs(o.work, k, b, n, node);
            w.samples.push(res.ns);
            w.checksums.push(res.out);
            if (res.run_ns !== undefined) w.detail = { run_ns: [...((w.detail?.['run_ns'] as number[] | undefined) ?? []), res.run_ns] };
            log(`js/${k.padEnd(10)} ${b.padEnd(15)} ${(res.ns / 1e6).toFixed(1).padStart(8)} ms${res.run_ns !== undefined ? ` (run ${(res.run_ns / 1e6).toFixed(1)} ms)` : ''}  ${res.out}`);
          } catch (e) {
            w.error = String((e as Error).message).trim().split('\n')[0];
            log(`js/${k} ${b}: ${w.error}`);
          }
        }
      const j1 = jiffies();
      const interference = timed
        ? Object.fromEntries([...j1].map(([c, [b1, t1]]) => { const [b0, t0j] = j0.get(c) ?? [b1, t1]; return [`cpu${c}`, t1 > t0j ? Math.round((1000 * (b1 - b0)) / (t1 - t0j)) / 10 : 0]; }))
        : null;
      rounds.push({ round: r, started: new Date(t0).toISOString(), seconds: Math.round((Date.now() - t0) / 100) / 10, clock_mhz, interference });
    }
  if (o.engines.includes('p4model') && o.kernels.length) work.push(...(await p4model(o, kb)));
  const cells: Cell[] = work.map(judgeCell);
  for (const c of cells) emit(c);
  machine.loadavg_end = loadavg().map(x => Math.round(x * 100) / 100);
  return {
    schema: SCHEMA,
    label: o.label || `${o.cmd} ${started.toISOString().slice(0, 10)}`,
    started: started.toISOString(),
    finished: new Date().toISOString(),
    commit: commit(),
    machine,
    tools,
    config: {
      rounds: o.rounds, calls: o.kernels.length ? o.calls : 0, warmup: o.warmup, baseline: o.baseline,
      workloads: [...o.kernels.map(k => `kernel/${k}`), ...progs.map(p => p.workload), ...o.js.map(k => `js/${k}`)],
      builds: [...new Set([...kb, ...pb, ...jb])], engines: o.engines,
    },
    timing: { timed, cpu: timed ? Number(process.env['CTK_UU_CPU'] ?? NaN) : null },
    rounds,
    cells,
  };
}

function write(o: Options, r: Results): void {
  const day = r.started.slice(0, 10);
  const json = o.out ?? join(o.work, 'results', `${day}-${hostname()}${o.label ? `-${o.label.replace(/[^\w.+-]+/g, '-')}` : ''}.json`);
  mkdirSync(dirname(json), { recursive: true });
  writeFileSync(json, `${JSON.stringify(r, null, 1)}\n`);
  writeFileSync(json.replace(/\.json$/, '.md'), renderMarkdown(r));
  writeFileSync(json.replace(/\.json$/, '.csv'), renderCsv(r));
  const js = renderJsCsv(r);
  if (js) writeFileSync(json.replace(/\.json$/, '.js.csv'), js);
  log(`wrote ${json} (and .md, .csv${js ? ', .js.csv' : ''})`);
}

async function main(argv: readonly string[]): Promise<number> {
  if (argv[0] === 'p4model-worker') {
    const [, work, build, k, div] = argv;
    process.stdout.write(JSON.stringify(runP4Model(work!, build!, k!, Number(div))));
    return 0;
  }
  const o = parseArgs(argv);
  if (o.cmd === 'check' && o.listItems) {
    printItems(checkItems(o));
    return 0;
  }
  if (o.cmd === 'check') {
    o.items = Items.fromEnv();
    o.items.unknown(checkItems(o), i => i.split('/')[0]!);
    // only what the items ask for is built and run (and the baseline, whose checksums the others are judged by)
    if (o.items.wanted) {
      const wanted = [...o.items.wanted].map(i => i.slice(i.indexOf('/') + 1));
      o.kernels = o.kernels.filter(k => wanted.includes(k));
      o.js = o.js.filter(k => wanted.includes(`js/${k}`));
      o.builds = [...new Set([...o.items.wanted].map(i => i.split('/')[0]!.split('@')[0]!))];
    }
  }
  switch (o.cmd) {
    case 'build':
      await buildAll(o);
      return 0;
    case 'run':
    case 'check': {
      const r = await runAll(o, await buildAll(o));
      if (o.cmd === 'run') write(o, r);
      const bad = r.cells.filter(c => !c.ok);
      if (o.cmd === 'check') {
        for (const c of bad) log(`WRONG: ${c.workload} ${c.build} ${c.engine}: ${c.error ?? `${c.checksum}, expected ${c.expected}`}`);
        log(`check: ${r.cells.length - bad.length} of ${r.cells.length} cells equal their expected results (${o.baseline}'s; node's output for js) (${r.config.workloads.length} workloads × ${r.config.builds.length} builds)`);
      } else process.stdout.write(renderMarkdown(r));
      return bad.length ? 1 : 0;
    }
    case 'report': {
      if (!o.files.length) throw new Error('report: name one or more results files');
      const r = combine(o.files.map(f => JSON.parse(readFileSync(f, 'utf8')) as Results));
      const md = renderMarkdown(r, { baseline: o.baseline });
      if (o.md) writeFileSync(o.md, md);
      if (o.csv) writeFileSync(o.csv, renderCsv(r, { baseline: o.baseline }));
      if (o.jsCsv) writeFileSync(o.jsCsv, renderJsCsv(r));
      process.stdout.write(md);
      return 0;
    }
    case 'list':
      process.stdout.write([...KERNELS.map(k => `kernel/${k.name}`), ...listPrograms(), ...JS_KERNELS.map(k => `js/${k.name}`)].join('\n') + '\n');
      return 0;
    default:
      process.stderr.write(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter(l => l.startsWith('//')).map(l => l.slice(3)).join('\n') + '\n');
      return o.cmd ? 2 : 0;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!existsSync(join(REPO, 'node_modules'))) log('bench: no node_modules at the repository root: run npm ci first');
  process.exitCode = await main(process.argv.slice(2));
}
