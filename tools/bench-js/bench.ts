// bench.ts — the JS benchmarks (CTK-JS-008, its design-doc/01 §11): apps/js's kernels compiled whole, timed against
// node 22.23.5 at V8's tiers (js.ts), in rounds, into tools/bench's results format. The same shape as tools/bench's
// runner:
//
//   node tools/bench-js/bench.ts build  [selection]            capture and compile what a run of the selection needs
//   node tools/bench-js/bench.ts run    [selection] [options]  build (unless --no-build), run, write FILE.json/.md/.csv/.js.csv
//   node tools/bench-js/bench.ts check  [selection]            each build once at the check sizes, its output against
//                                                              node's: the correctness gate (bench-js); nothing timed;
//                                                              --list-items prints its items and runs nothing
//   node tools/bench-js/bench.ts report FILE.json… [--md FILE] [--csv FILE] [--js-csv FILE]
//                                                              the report of results files; several: their rounds together
//   node tools/bench-js/bench.ts train  [selection]            the training runs of the profiled builds (CTK-JS-014): each
//                                                              kernel at its train n on the ign interpreter, recorded;
//                                                              WORK/js/<kernel>-<train>.profile.json and .profile.txt
//   node tools/bench-js/bench.ts list                          the workloads
// selection:
//   --workloads LIST   the JS kernels (default all): js/fib or fib, …; js/startup, the empty program, comes with any
//   --builds LIST      node node-sparkplug node-jitless ours ours-wasm ign ours-pgo ours-pgo-wasm (the default: all)
//   --work DIR         builds and results (default tools/bench-js/out)
//   --train-n N        the profiled builds' training size, for every kernel selected (default each kernel's train n;
//                      never its timed n): a training-size sensitivity run
// options:
//   --rounds R (default 3)  --label L  --out FILE.json (default WORK/results/<date>-<host>[-L].json)  --no-build
//
// check's items (tools/gate and gated) are `<build>/<kernel>` (`ours-wasm/fib`), keyed by the build; GATED_ITEMS checks
// only those, GATED_RESULTS gets a line per cell as it is judged. A sample is one process's wall time; the runners'
// own times are each cell's `detail.run_ns`. Timed runs: tools/bench-js/uu.sh (a gated `timing` request) on uu.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Items, printItems } from '@go-go-golems/ctk-wasm/items';
import { SCHEMA, combine, machineInfo, renderCsv, withSummary } from '@go-go-golems/ctk-bench/results';
import type { Cell, Results, Round } from '@go-go-golems/ctk-bench/results';
import { commit, log, resultsFile, startRound, timing, writeResults } from '@go-go-golems/ctk-bench/runner';
import { DEFAULT_JS_BUILDS, JS_BUILDS, JS_KERNELS, buildJs, jsExpected, jsKernel, jsSize, jsTools, node22, runJs, trainJs, trainSize } from './js.ts';
import { PER_ROUND, renderJsCsv, renderJsMarkdown } from './render.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../..');

export interface Options {
  cmd: string;
  /** the kernels, in JS_KERNELS' order, `startup` among them */
  kernels: string[];
  builds: string[];
  work: string;
  rounds: number;
  label: string;
  out: string | null;
  build: boolean;
  files: string[];
  md: string | null;
  csv: string | null;
  jsCsv: string | null;
  /** check: the cells asked for, and where their lines go (GATED_ITEMS, GATED_RESULTS); null: every cell, no lines */
  items: Items | null;
  listItems: boolean;
  /** the profiled builds' training size (--train-n), else each kernel's */
  trainN: number | undefined;
}

export function parseArgs(argv: readonly string[]): Options {
  const o: Options = {
    cmd: argv[0] ?? '', kernels: [], builds: [...DEFAULT_JS_BUILDS], work: join(HERE, 'out'), rounds: 3, label: '', out: null,
    build: true, files: [], md: null, csv: null, jsCsv: null, items: null, listItems: false, trainN: undefined,
  };
  let workloads: string[] = [];
  const list = (v: string | undefined) => (v ?? '').split(',').filter(Boolean);
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i]!;
    const v = argv[i + 1];
    const takes = () => { i++; return v; };
    switch (a) {
      case '--workloads': workloads = list(takes()); break;
      case '--builds': o.builds = list(takes()); break;
      case '--work': o.work = resolve(takes() ?? ''); break;
      case '--rounds': {
        const x = Number(takes());
        if (!Number.isInteger(x) || x < 1) throw new Error('--rounds needs an integer of at least 1');
        o.rounds = x;
        break;
      }
      case '--label': o.label = takes() ?? ''; break;
      case '--train-n': {
        const x = Number(takes());
        if (!Number.isInteger(x) || x < 1) throw new Error('--train-n needs an integer of at least 1');
        o.trainN = x;
        break;
      }
      case '--out': o.out = resolve(takes() ?? ''); break;
      case '--md': o.md = resolve(takes() ?? ''); break;
      case '--csv': o.csv = resolve(takes() ?? ''); break;
      case '--js-csv': o.jsCsv = resolve(takes() ?? ''); break;
      case '--list-items': o.listItems = true; break;
      case '--no-build': o.build = false; break;
      default:
        if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
        o.files.push(resolve(a));
    }
  }
  const asked = !workloads.length || workloads.includes('js') ? JS_KERNELS.map(k => k.name) : workloads.map(w => jsKernel(w.replace(/^js\//, '')).name);
  // the startup program is what each build's run time is taken less (render.ts), so it comes with any kernel
  o.kernels = JS_KERNELS.map(k => k.name).filter(k => asked.includes(k) || k === 'startup');
  for (const b of o.builds) if (!(b in JS_BUILDS)) throw new Error(`unknown build ${b} (${Object.keys(JS_BUILDS).join(' ')})`);
  if (o.cmd === 'check') o.rounds = 1;
  return o;
}

/** check's items: every build of every kernel */
export const checkItems = (o: Options): string[] => o.kernels.flatMap(k => o.builds.map(b => `${b}/${k}`));

interface Work {
  kernel: string;
  build: string;
  n: number;
  samples: number[];
  outputs: string[];
  run_ns: number[];
  /** a profiled build's training size */
  train?: number;
  expected?: string;
  error?: string;
}

/** a cell from its rounds: ok when every round printed node's output */
function judge(w: Work): Cell {
  const out = w.outputs[0] ?? null;
  const consistent = w.outputs.every(x => x === out);
  const ok = !w.error && out !== null && consistent && out === w.expected;
  return withSummary({
    workload: `js/${w.kernel}`, build: w.build, engine: 'host', unit: 'ns', n: w.n, samples: w.samples, checksum: out, expected: w.expected ?? null, ok,
    ...(w.error ? { error: w.error } : !consistent ? { error: `results differ between rounds: ${[...new Set(w.outputs)].join(', ')}` } : {}),
    ...(w.run_ns.length || w.train !== undefined ? { detail: { ...(w.run_ns.length ? { run_ns: w.run_ns } : {}), ...(w.train !== undefined ? { train_n: w.train } : {}) } } : {}),
  });
}

export async function runAll(o: Options, tools: Record<string, string>): Promise<Results> {
  const started = new Date();
  const machine = machineInfo();
  const items = o.items ?? new Items();
  const node = node22();
  const check = o.cmd === 'check';
  const work: Work[] = [];
  const rounds: Round[] = [];
  for (let r = 1; r <= o.rounds; r++) {
    const endRound = startRound(r, o.rounds);
    for (const k of o.kernels)
      for (const b of o.builds) {
        if (!items.wants(`${b}/${k}`)) continue;
        const n = jsSize(jsKernel(k), b, check);
        let w = work.find(x => x.kernel === k && x.build === b);
        const train = JS_BUILDS[b]!.profiled ? trainSize(jsKernel(k), o.trainN) : null;
        if (!w) work.push((w = { kernel: k, build: b, n, samples: [], outputs: [], run_ns: [], ...(train !== null ? { train } : {}) }));
        if (w.error) continue;
        try {
          w.expected ??= jsExpected(o.work, k, n);
          const res = runJs(o.work, k, b, n, node);
          w.samples.push(res.ns);
          w.outputs.push(res.out);
          if (res.run_ns !== undefined) w.run_ns.push(res.run_ns);
          log(`js/${k.padEnd(10)} ${b.padEnd(15)} ${(res.ns / 1e6).toFixed(1).padStart(8)} ms${res.run_ns !== undefined ? ` (run ${(res.run_ns / 1e6).toFixed(1)} ms)` : ''}  ${res.out}`);
        } catch (e) {
          w.error = String((e as Error).message).trim().split('\n')[0];
          log(`js/${k} ${b}: ${w.error}`);
        }
      }
    rounds.push(endRound());
  }
  const cells = work.map(judge);
  if (check)
    for (const c of cells) {
      const ms = c.samples.reduce((a, b) => a + b, 0) / 1e6;
      items.record({ item: `${c.build}/${c.workload.slice(3)}`, key: c.build, outcome: c.ok ? 'pass' : 'fail', ms, ...(c.ok ? {} : { error: c.error ?? `${c.checksum}, expected ${c.expected}` }) });
    }
  machine.loadavg_end = loadavg().map(x => Math.round(x * 100) / 100);
  return {
    schema: SCHEMA,
    label: o.label || `${o.cmd} ${started.toISOString().slice(0, 10)}`,
    started: started.toISOString(),
    finished: new Date().toISOString(),
    commit: commit(),
    machine,
    tools,
    config: { rounds: o.rounds, calls: 0, warmup: 0, baseline: 'node', workloads: o.kernels.map(k => `js/${k}`), builds: o.builds, engines: ['host'], ...(o.trainN !== undefined ? { train_n: o.trainN } : {}) },
    timing: timing(),
    rounds,
    cells,
  };
}

async function main(argv: readonly string[]): Promise<number> {
  const o = parseArgs(argv);
  if (o.cmd === 'check' && o.listItems) {
    printItems(checkItems(o));
    return 0;
  }
  if (o.cmd === 'check') {
    o.items = Items.fromEnv();
    o.items.unknown(checkItems(o), i => i.split('/')[0]!);
    // only what the items ask for is built and run
    if (o.items.wanted) {
      const wanted = [...o.items.wanted];
      o.kernels = o.kernels.filter(k => wanted.some(i => i.endsWith(`/${k}`)));
      o.builds = o.builds.filter(b => wanted.some(i => i.startsWith(`${b}/`)));
    }
  }
  switch (o.cmd) {
    case 'build':
      buildJs(o.work, o.kernels, o.builds, false, log, { trainN: o.trainN });
      return 0;
    case 'train':
      node22(true);
      for (const k of o.kernels) {
        const n = trainSize(jsKernel(k), o.trainN);
        if (n !== null) trainJs(o.work, k, n, log);
      }
      return 0;
    case 'run':
    case 'check': {
      const tools = o.build ? buildJs(o.work, o.kernels, o.builds, o.cmd === 'check', log, { trainN: o.trainN }) : jsTools();
      const r = await runAll(o, tools);
      const bad = r.cells.filter(c => !c.ok);
      if (o.cmd === 'run') {
        writeResults(resultsFile(r, o.work, o.out, o.label), r, { '.md': renderJsMarkdown(r), '.csv': renderCsv(r, { baseline: 'node' }), '.js.csv': renderJsCsv(r) });
        process.stdout.write(renderJsMarkdown(r));
      } else {
        for (const c of bad) log(`WRONG: ${c.workload} ${c.build}: ${c.error ?? `${c.checksum}, expected ${c.expected}`}`);
        log(`check: ${r.cells.length - bad.length} of ${r.cells.length} cells print node's output (${o.kernels.length} workloads × ${o.builds.length} builds)`);
      }
      return bad.length ? 1 : 0;
    }
    case 'report': {
      if (!o.files.length) throw new Error('report: name one or more results files');
      const r = combine(o.files.map(f => JSON.parse(readFileSync(f, 'utf8')) as Results), { perRound: PER_ROUND });
      const md = renderJsMarkdown(r);
      if (o.md) writeFileSync(o.md, md);
      if (o.csv) writeFileSync(o.csv, renderCsv(r, { baseline: 'node' }));
      if (o.jsCsv) writeFileSync(o.jsCsv, renderJsCsv(r));
      process.stdout.write(md);
      return 0;
    }
    case 'list':
      process.stdout.write(JS_KERNELS.map(k => `js/${k.name}`).join('\n') + '\n');
      return 0;
    default:
      process.stderr.write(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter(l => l.startsWith('//')).map(l => l.slice(3)).join('\n') + '\n');
      return o.cmd ? 2 : 0;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!existsSync(join(REPO, 'node_modules'))) log('bench-js: no node_modules at the repository root: run npm ci first');
  process.exitCode = await main(process.argv.slice(2));
}
