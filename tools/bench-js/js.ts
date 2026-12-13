// js.ts — the JS workloads (CTK-JS-008, its design-doc/01; CTK-JS-016's real programs): apps/js/bench's JavaScript
// kernels and real programs, compiled whole by apps/js and timed against node 22.23.5 at V8's tiers. Every build runs
// one process per sample, and the sample is its wall time; each runner but the native one also reports the time of the
// program alone inside the process (`run_ns` on standard error, kept in the cell's `detail.run_ns`):
//
//   node            node 22.23.5, all of V8's tiers (Ignition, Sparkplug, TurboFan; this node has no Maglev)
//   node-sparkplug  node --max-opt=1: Ignition and Sparkplug, V8's baseline compiler
//   node-jitless    node --jitless: Ignition only
//   ours            the whole program compiled by our native backend, run by ctk-run's WASI host (ctkc-wasi)
//   ours-wasm       the whole program as Wasm on node 22.23.5's engine (Liftoff, then TurboFan), fd_write in JS
//   ign             apps/js's ign interpreter, in node 22.23.5, at a smaller n (the workload's `ign`)
//   ours-pgo        ours, compiled with the profile of a training run (CTK-JS-014): the workload at its training size
//                   (`train`, never the timed size) on the ign interpreter, recorded (apps/js's profile.ts)
//   ours-pgo-wasm   the same as Wasm
//
// ours and ours-wasm are ctk-run's compileNative and ctk-backend's wasmBinary, runWhole's builds: mid's optimizer, then the backend.
// Each workload is built in a node process of its own, with a heap of BUILD_HEAP_MB (buildJs, buildWorkload).
// The node builds run a program as apps/js's capture does (js/node-run.cjs); every node is the one that captures,
// node v22.23.5, never the machine's. A workload is a kernel (`apps/js/bench/<name>.js`, whose `run(n)` the program
// calls) or a program (CTK-JS-016: an Octane benchmark with programs/octane-shim.js, its check and octane-run.js, or a
// driver bundled with apps/js's ladder's packages; programs.ts). Its constants (`N`, and a program's `K`, `R`, `SEED`,
// `INPUT`) are put before it; each size is its own program, captured (node's output is the expected one) and
// compiled whole. Work directory: js/<name>-<tag>.{js,listing,stdout,wasm,so} with the tag the size's constants,
// js/<name>-<tag>.pgo.{wasm,so} (the profiled builds), <build file>.compile.json (what each compile took, CTK-JS-016),
// js/<name>-<train tag>.profile.json and .profile.txt (a training run's profile), js/native/ (the WASI host).

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NODE_RELEASE, V8_VERSION, capture, captureNode, compileSource, compileWhole, describeMatch, describeProfile, importProgram, recordProfile, translate, writeProfile } from '@go-go-golems/ctk-js';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import type { MidProgram } from '@go-go-golems/ctk-mid';
import type { Profile } from '@go-go-golems/ctk-js';
import { optimizeMid } from '@go-go-golems/ctk-mid';
import { buildWasiHost, compileNative } from '@go-go-golems/ctk-run/native';
import { installNode22 } from '../../apps/js/tools/node22.ts';
import { programSource } from './programs.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
export const JS_KERNEL_DIR = resolve(HERE, '../../apps/js/bench');

/** a program's constants: numbers and strings; `INPUT` names a file under the ladder's node_modules whose text it is */
export type Consts = Record<string, number | string>;

export interface JsWorkload {
  name: string;
  /** a kernel (apps/js/bench) or a real program (CTK-JS-016: programs.ts makes it) */
  kind: 'kernel' | 'program';
  /** the timed size (the constant N); `ign` the interpreter's (smaller: run times are scaled by n / ign); `check` the
   * checks'; `train` the training run's, whose profile the profiled builds are compiled with (never n; null: no
   * training, the startup program) */
  n: number;
  ign: number;
  check: number;
  train: number | null;
  /** a program's other constants at every size, and those a size overrides: a training input of its own (another
   * seed, another file), a smaller check input */
  consts?: Consts;
  at?: { ign?: Consts; check?: Consts; train?: Consts };
}

/** one size of a workload: its N, all its constants, and the tag its files are named by */
export interface Size {
  n: number;
  consts: Consts;
  tag: string;
}

// kernel sizes (design-doc/01 §4): n for about 0.3-2 s of full node, or, for the kernels that allocate, for at most
// about 600 MB of ours' arena (no collector before CTK-JS-005); ign n for one or two seconds of the interpreter; train n
// (CTK-JS-014) about half the interpreter's, a size of its own: under a second of recording each. series' is past
// 46341, where (k + 1) * (k + 1) leaves int32 (CTK-JS-012 §2.4): a training run below it records Smi results there.
// Program sizes (CTK-JS-016 design-doc/01 §2.3): n for 0.3-0.6 s of full node; ign N 1 (or a few) at the timed input;
// check N 1 at a small input; the training run at a small N on an input of its own where the program has one (an
// Octane benchmark's input is fixed: a smaller N, and for splay another seed)
const kernel = (name: string, n: number, ign: number, check: number, train: number | null): JsWorkload => ({ name, kind: 'kernel', n, ign, check, train });
const program = (name: string, n: number, ign: number, check: number, train: number, consts: Consts, at: JsWorkload['at'] = {}): JsWorkload => ({ name, kind: 'program', n, ign, check, train, consts, at });
export const JS_WORKLOADS: readonly JsWorkload[] = [
  kernel('fib', 2000, 8, 2, 4),
  kernel('loop', 100_000_000, 200_000, 1000, 100_000),
  kernel('gcd', 3_000_000, 20_000, 100, 10_000),
  kernel('collatz', 1_000_000, 3000, 50, 1500),
  kernel('primes', 2_000_000, 2000, 50, 1000),
  kernel('mandel', 900, 16, 2, 8),
  kernel('series', 5_000_000, 100_000, 100, 50_000),
  kernel('strbuild', 30_000, 200, 5, 100),
  kernel('numstr', 2_000_000, 10_000, 50, 5000),
  kernel('closures', 3_000_000, 30_000, 50, 15_000),
  kernel('trycatch', 3_000_000, 30_000, 50, 15_000),
  kernel('strsearch', 100_000, 5000, 20, 2500),
  // objects and arrays (CTK-JS-007): named properties of plain objects, a scheduler of tasks with prototype methods,
  // double fields, and elements of small integers and doubles
  kernel('props', 40_000_000, 40_000, 50, 20_000),
  kernel('sched', 30_000_000, 40_000, 50, 20_000),
  kernel('nbody', 3_000_000, 4000, 10, 2000),
  kernel('arrays', 40_000, 40, 2, 5),
  // the cost of starting each build's process: no work, `console.log(0)`
  kernel('startup', 0, 0, 0, null),
  // real programs (CTK-JS-016): five Octane benchmarks (downloaded, programs/octane.ts) …
  program('richards', 1000, 10, 1, 5, { SEED: 49734321 }),
  program('deltablue', 1000, 10, 1, 5, { SEED: 49734321 }),
  program('navier-stokes', 30, 1, 1, 2, { SEED: 49734321 }),
  program('splay', 150, 1, 1, 2, { SEED: 49734321 }, { train: { SEED: 1234567 } }),
  program('crypto', 40, 1, 1, 2, { SEED: 49734321 }),
  // … and five over the ladder's packages, on generated inputs or a real file
  program('acorn-parse', 8, 1, 1, 2, { INPUT: 'acorn/dist/acorn.js' }, { train: { INPUT: 'react/cjs/react.production.js' } }),
  program('react-ssr', 200, 5, 1, 2, { R: 200, SEED: 12345 }, { check: { R: 20 }, train: { R: 50, SEED: 54321 } }),
  program('semver-many', 5, 1, 1, 1, { K: 200, SEED: 7 }, { check: { K: 50 }, train: { K: 50, SEED: 70 } }),
  program('picomatch-many', 80, 2, 1, 1, { K: 2000, SEED: 11 }, { check: { K: 300 }, train: { K: 300, SEED: 110 } }),
  program('cookie-many', 200, 5, 1, 2, { K: 2000, SEED: 3 }, { check: { K: 300 }, train: { K: 300, SEED: 30 } }),
];

export type JsRunner = 'node' | 'native' | 'wasm' | 'ign';
export interface JsBuild {
  runner: JsRunner;
  /** V8 flags of a node build */
  flags?: string[];
  /** compiled with the profile of a training run (CTK-JS-014) */
  profiled?: boolean;
  /** false: compiled without OSR versions (apps/js's `osr: false`, CTK-JS-022: the A/B's before) */
  osr?: false;
  /** compiled from the program's source by apps/js's own front end (CTK-JS-019), not from node's listing */
  front?: boolean;
  what: string;
}

export const JS_BUILDS: Record<string, JsBuild> = {
  node: { runner: 'node', flags: [], what: 'node 22.23.5: Ignition, Sparkplug, TurboFan' },
  'node-sparkplug': { runner: 'node', flags: ['--max-opt=1'], what: 'node 22.23.5 --max-opt=1: Ignition and Sparkplug' },
  'node-jitless': { runner: 'node', flags: ['--jitless'], what: 'node 22.23.5 --jitless: Ignition' },
  ours: { runner: 'native', what: 'the whole program, natively (mid\'s optimizer, our backend; apps/wasm\'s WASI host)' },
  'ours-wasm': { runner: 'wasm', what: 'the whole program as Wasm on node 22.23.5 (Liftoff, then TurboFan)' },
  ign: { runner: 'ign', what: 'the ign interpreter in node 22.23.5, at a smaller n' },
  'ours-pgo': { runner: 'native', profiled: true, what: 'ours, compiled with the profile of a training run at the workload\'s train size' },
  'ours-pgo-wasm': { runner: 'wasm', profiled: true, what: 'ours-wasm, compiled with the profile of a training run at the workload\'s train size' },
  'ours-pgo-no-osr': { runner: 'native', profiled: true, osr: false, what: 'ours-pgo without OSR versions (CTK-JS-022): a bailout goes on generically to the end of its invocation' },
  'ours-front': { runner: 'native', front: true, what: 'ours, compiled from the source by apps/js\'s own front end (every function, no capture)' },
};
/** the builds a run makes when none are named: every one (the profiled builds since CTK-JS-014's guarded code) but
 * ours-pgo-no-osr, an A/B's build, named when wanted */
export const DEFAULT_JS_BUILDS: readonly string[] = Object.keys(JS_BUILDS).filter(b => b !== 'ours-pgo-no-osr');

export const jsWorkload = (name: string): JsWorkload => {
  const k = JS_WORKLOADS.find(x => x.name === name);
  if (!k) throw new Error(`no JS workload ${name}`);
  return k;
};

/** a size of a workload: N and its constants at that role */
export function sizeOf(w: JsWorkload, n: number, role: 'run' | 'ign' | 'check' | 'train'): Size {
  const consts: Consts = { N: n, ...(w.consts ?? {}), ...((role !== 'run' && w.at?.[role]) || {}) };
  const tag = w.kind === 'kernel' ? String(n) : Object.entries(consts).map(([k, v]) => `${k}${k === 'INPUT' ? String(v).replace(/^.*\//, '').replace(/\.js$/, '') : v}`).join('-');
  return { n, consts, tag };
}
/** the size a build of a workload runs at: the check size in checks, the interpreter's for ign, else n */
export const jsSize = (w: JsWorkload, build: string, check: boolean): Size => (check ? sizeOf(w, w.check, 'check') : build === 'ign' ? sizeOf(w, w.ign, 'ign') : sizeOf(w, w.n, 'run'));
/** the training size of a workload: `trainN` when given (a sensitivity run), else its table's */
export const trainSize = (w: JsWorkload, trainN?: number): Size | null => (w.train === null ? null : sizeOf(w, trainN ?? w.train, 'train'));

const base = (work: string, name: string, s: Size) => join(work, 'js', `${name}-${s.tag}`);
/** a build's compiled program (`.so`, `.wasm`): the profiled builds' have their own */
const compiled = (work: string, name: string, build: string, s: Size) => `${base(work, name, s)}${JS_BUILDS[build]?.profiled ? '.pgo' : JS_BUILDS[build]?.front ? '.front' : ''}${JS_BUILDS[build]?.osr === false ? '-no-osr' : ''}`;
/** what a build's compile took (CTK-JS-016): beside its `.so` or `.wasm` */
const compileRecord = (work: string, name: string, build: string, s: Size) => `${compiled(work, name, build, s)}.${JS_BUILDS[build]!.runner}.compile.json`;
/** a training run's profile */
export const profileFile = (work: string, name: string, train: Size) => `${base(work, name, train)}.profile.json`;
const nativeDir = (work: string) => join(work, 'js', 'native');

/** node v22.23.5, as apps/js's captures find it; installed into the third-party directory when it is not there */
export function node22(install = false): string {
  const n = captureNode();
  if (n) return n;
  if (!install) throw new Error(`no node ${NODE_RELEASE}: run npm run node22 -w apps/js (or bench.ts build)`);
  return installNode22();
}

export function jsTools(): Record<string, string> {
  return { node22: `${NODE_RELEASE} (V8 ${V8_VERSION})` };
}

/** the workload at one size: its program and capture (listing, node's output) in the work directory */
function captureWorkload(work: string, w: JsWorkload, s: Size): { source: string; listing: string; stdout: string; ms: number } {
  const file = base(work, w.name, s);
  const source = w.kind === 'kernel' ? `const N = ${s.n};\n${readFileSync(join(JS_KERNEL_DIR, `${w.name}.js`), 'utf8')}` : programSource(w.name, s.consts, join(work, 'js'));
  writeFileSync(`${file}.js`, source);
  const t0 = Date.now();
  const cap = capture(`${file}.js`, { timeout: 600_000 });
  if (cap.status !== 0) throw new Error(`js/${w.name} at ${s.tag}: the capture failed: ${cap.stderr.trim().split('\n').slice(-1)[0]}`);
  writeFileSync(`${file}.listing`, cap.listing, 'latin1');
  writeFileSync(`${file}.stdout`, cap.stdout);
  return { source, listing: cap.listing, stdout: cap.stdout, ms: Date.now() - t0 };
}

/**
 * A training run (CTK-JS-014): the workload at its training size, captured, run on the ign interpreter with a
 * recorder; its output must be node's. Writes the profile (`<name>-<tag>.profile.json`) and its text (`.profile.txt`).
 */
export function trainJs(work: string, name: string, train: Size, log: (s: string) => void): Profile {
  mkdirSync(join(work, 'js'), { recursive: true });
  const cap = captureWorkload(work, jsWorkload(name), train);
  const { module, skipped } = translate(importProgram(cap.listing, cap.source));
  if (skipped.length) throw new Error(`js/${name}: not translated: ${skipped.map(s => s.error.message).join('; ')}`);
  let out = '';
  const global = Object.create(globalThis, { console: { value: { log: (...a: unknown[]) => void (out += `${a.map(String).join(' ')}\n`) } } }) as object;
  const t0 = Date.now();
  const profile = recordProfile(module, { global, write: t => void (out += t), label: `js/${name} ${train.tag}` });
  if (out !== cap.stdout) throw new Error(`js/${name}: the training run at ${train.tag} printed ${JSON.stringify(out.slice(0, 300))}, node ${JSON.stringify(cap.stdout.slice(0, 300))}`);
  writeFileSync(profileFile(work, name, train), writeProfile(profile));
  writeFileSync(profileFile(work, name, train).replace(/\.json$/, '.txt'), `${describeProfile(profile)}\n`);
  log(`train: js/${name} ${train.tag}: recorded in ${Date.now() - t0} ms, ${Object.keys(profile.functions).length} functions`);
  return profile;
}

/** what a compiled build's compile took (CTK-JS-016 design-doc/01 §4), ms per stage: `compileWhole` (apps/js),
 * `optimizeMid` (mid's optimizer, once for the builds of one compile), then the build's own (compileNative's, wasmBinary's:
 * the backend's stages, cc), and the binary's bytes */
export interface CompileRecord {
  ms: Record<string, number>;
  bytes: number;
  /** High-water mark for this workload's Node process through this build, including any earlier builds. */
  buildPeakKiB: number;
}
const rounded = (t: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, Math.round(v * 10) / 10]));

/** the compile record of a build of a workload at a size, when its build wrote one */
export function readCompileRecord(work: string, name: string, build: string, s: Size): CompileRecord | null {
  const f = compileRecord(work, name, build, s);
  return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as CompileRecord) : null;
}

/** what one whole compile is made for: the builds of a kind share it. `wasm`: for Wasm's engine (true), for native
 * (false), or for both alike (null, the unprofiled compiles) */
interface CompileKind {
  profiled: boolean;
  wasm: boolean | null;
  osr: boolean;
  front: boolean;
}
const COMPILE_KINDS: readonly CompileKind[] = [
  { profiled: false, wasm: null, osr: true, front: false },
  { profiled: true, wasm: false, osr: true, front: false },
  { profiled: true, wasm: true, osr: true, front: false },
  { profiled: true, wasm: false, osr: false, front: false },
  { profiled: false, wasm: null, osr: true, front: true },
];
const sameKind = (b: JsBuild, k: CompileKind): boolean =>
  (b.runner === 'native' || b.runner === 'wasm') && !!b.profiled === k.profiled && !!b.front === k.front && (b.osr !== false) === k.osr && (k.wasm === null || (b.runner === 'wasm') === k.wasm);

/** a workload's capture compiled whole (with the profile, when there is one), as what its builds take: its functions
 * and its shell. The rest of compileWhole's result (the ign module, the TJS IR, the image: hundreds of MB for a real
 * program) is gone when this returns; `note` is what the build's log line says of it */
function compileWholeFor(name: string, cap: { source: string; listing: string }, profile: Profile | null, { wasm, osr, front }: CompileKind): { input: MidProgram; note: string } {
  let program;
  if (front) {
    const r = compileSource(cap.source);
    if (r.refused.length) throw new Error(`js/${name}: our front end refused ${r.refused.map(x => `${x.fn}: ${x.error.message}`).join('; ')}`);
    program = r.program;
  } else program = importProgram(cap.listing, cap.source);
  const { module, skipped } = translate(program);
  if (skipped.length) throw new Error(`js/${name}: not translated: ${skipped.map(s => s.error.message).join('; ')}`);
  const p = compileWhole(module, profile ? { profile, tierUpOnEntry: !!wasm, osr } : {});
  if (p.rejected.size) throw new Error(`js/${name}: does not compile whole: ${[...p.rejected].map(([f, why]) => `${f}: ${why}`).join('; ')}`);
  return { input: { ir: p.ir, module: p.module, features: p.features }, note: `${p.compiled.length} functions${p.feedback ? `; ${describeMatch(p.feedback)}` : ''}` };
}

/**
 * The compiled builds of a workload at a size (`builds`: ours and ours-wasm, or their profiled twins) from one whole
 * compile: mid's optimizer once, in place, then each build's backend, and what each compile took. While a backend
 * runs, only the optimized functions and the shell are live (and the backend's own copy); none of it outlives the
 * call, so the next compile starts from an empty heap. Holding compileWhole's whole result, the functions before the
 * optimizer and the previous compile's program besides, acorn-parse's profiled native build needed more than node's
 * 4 GB heap (r3628).
 */
function compileBuilds(work: string, name: string, size: Size, cap: { source: string; listing: string }, builds: readonly string[], profile: Profile | null, kind: CompileKind): string {
  const t0 = performance.now();
  const { input, note } = compileWholeFor(name, cap, profile, kind);
  const whole = performance.now() - t0;
  const t1 = performance.now();
  optimizeMid(input.ir);
  const optimized = performance.now() - t1;
  for (const b of builds) {
    const file = compiled(work, name, b, size);
    let times: Record<string, number>, bytes: number;
    if (JS_BUILDS[b]!.runner === 'wasm') {
      const start = performance.now();
      const binary = wasmBinary(input);
      times = { emit: performance.now() - start };
      writeFileSync(`${file}.wasm`, binary);
      bytes = binary.length;
    } else {
      times = compileNative(input, `${file}.so`, nativeDir(work)).times;
      bytes = statSync(`${file}.so`).size;
    }
    const rec: CompileRecord = { ms: rounded({ compileWhole: whole, optimizeMid: optimized, ...times }), bytes, buildPeakKiB: process.resourceUsage().maxRSS };
    writeFileSync(compileRecord(work, name, b, size), JSON.stringify(rec));
  }
  return note;
}

/**
 * The heap of a workload's build process, in MB (`--max-old-space-size`). node's default is about 4 GB on these hosts;
 * one real program's build has needed more (r3628: acorn-parse's profiled native build, before compileBuilds kept only
 * the optimized functions; CTK-JS-017's inlining measured profiled native builds up to 4.0 GB of the old build). 8 GB
 * is twice the largest measured, a ceiling rather than a reservation: uu has 62 GB, bling 128 GB, and one build
 * process runs per bench.ts.
 */
export const BUILD_HEAP_MB = 8192;

/**
 * Build what the JS builds need at each size they run at: the program, its capture (listing and node's output), and
 * for ours and ours-wasm the program compiled whole (a shared object, a Wasm module), with what each compile took.
 * Always built anew: the compiler may have changed since. Each workload is built in a process of its own
 * (buildWorkload, with a BUILD_HEAP_MB heap), so that one program's build starts from nothing and gives everything
 * back; its lines go to standard error. `jobs` (default 1) of them run at once, the workloads in their order: at most
 * `jobs` × BUILD_HEAP_MB of heap.
 */
export async function buildJs(work: string, names: readonly string[], builds: readonly string[], check: boolean, opts: { trainN?: number; jobs?: number } = {}): Promise<Record<string, string>> {
  node22(true);
  mkdirSync(join(work, 'js'), { recursive: true });
  const host = builds.some(b => JS_BUILDS[b]?.runner === 'native') ? buildWasiHost(nativeDir(work)) : null;
  const queue = [...names];
  const failed: string[] = [];
  const worker = async (): Promise<void> => {
    for (let name = queue.shift(); name !== undefined; name = queue.shift()) {
      const job: BuildJob = { work, name, builds: [...builds], check, ...(opts.trainN !== undefined ? { trainN: opts.trainN } : {}) };
      const argv = ['--conditions=ctk-source', '--stack-size=4000', `--max-old-space-size=${BUILD_HEAP_MB}`, fileURLToPath(import.meta.url), JSON.stringify(job)];
      const end = await new Promise<string | null>(res => {
        const c = spawn(process.execPath, argv, { stdio: ['ignore', 'inherit', 'inherit'] });
        c.on('error', e => res(e.message));
        c.on('close', (code, signal) => res(code === 0 ? null : (signal ?? `exit ${code}`)));
      });
      if (end !== null) failed.push(`js/${name} (${end})`);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(opts.jobs ?? 1, names.length)) }, worker));
  if (failed.length) throw new Error(`the builds of ${failed.join(', ')} failed (their errors are above)`);
  return { ...jsTools(), ...(host ? { 'ctkc-wasi': host } : {}) };
}

/** one workload's build, as buildJs hands it to its process */
interface BuildJob {
  work: string;
  name: string;
  builds: string[];
  check: boolean;
  trainN?: number;
}

/** a workload's build, in this process: its training run (the profiled builds'), then at each size its capture and
 * compiles (buildJs runs it in a process of its own; the WASI host is built) */
export function buildWorkload(job: BuildJob, log: (s: string) => void): void {
  const { work, name } = job;
  const w = jsWorkload(name);
  const sizes = new Map<string, { size: Size; builds: Set<string> }>();
  for (const b of job.builds) {
    const s = jsSize(w, b, job.check);
    if (!sizes.has(s.tag)) sizes.set(s.tag, { size: s, builds: new Set() });
    sizes.get(s.tag)!.builds.add(b);
  }
  // the profiled builds' training run, once per workload, at its training size: never the size they run at
  const train = trainSize(w, job.trainN);
  const profiled = [...sizes.values()].filter(x => [...x.builds].some(b => JS_BUILDS[b]!.profiled));
  for (const { size } of profiled) if (train && train.tag === size.tag && size.n !== 0) throw new Error(`js/${name}: trained at ${size.tag}, the size it runs at (a training size must be its own)`);
  const profile = profiled.length && train !== null ? trainJs(work, name, train, log) : null;
  for (const { size, builds: bs } of sizes.values()) {
    const cap = captureWorkload(work, w, size);
    const done: string[] = [`captured in ${cap.ms} ms`];
    // one compile per kind: unprofiled (native and Wasm alike), profiled for native, profiled for Wasm (whose engine
    // tiers up on entry alone: apps/js inlines less for it, CTK-JS-017 D4), profiled for native without OSR versions
    // (CTK-JS-022), and one from the source by our own front end (CTK-JS-019)
    for (const kind of COMPILE_KINDS) {
      const these = [...bs].filter(b => sameKind(JS_BUILDS[b]!, kind));
      if (!these.length) continue;
      const t0 = performance.now();
      const note = compileBuilds(work, name, size, cap, these, kind.profiled ? profile : null, kind);
      const how = `${kind.profiled && train ? ` with the profile of ${train.tag}${kind.wasm ? ' for Wasm' : ''}` : ''}${kind.osr ? '' : ' without OSR versions'}${kind.front ? ' from the source by our front end' : ''}`;
      done.push(`compiled whole${how} in ${Math.round(performance.now() - t0)} ms (${note})`);
    }
    log(`build: js/${name} ${size.tag}: ${done.join(', ')}`);
  }
}

export interface JsRun {
  /** wall time of the process */
  ns: number;
  /** what the runner measured inside the process (none for the native build) */
  run_ns?: number;
  /** the collections the run made (the Wasm build's runner reads the module's gc_count) */
  gc?: number;
  /** what the program printed, its last newline removed */
  out: string;
}

/** node's output at that size, from the build's capture */
export function jsExpected(work: string, name: string, s: Size): string {
  const f = `${base(work, name, s)}.stdout`;
  if (!existsSync(f)) throw new Error(`js/${name} at ${s.tag} is not built (bench.ts build --workloads js/${name})`);
  return readFileSync(f, 'utf8').replace(/\n$/, '');
}

/** the command of one run of a build */
export function jsCommand(work: string, name: string, build: string, s: Size, node: string): [string, string[]] {
  const b = JS_BUILDS[build];
  if (!b) throw new Error(`no JS build ${build}`);
  const file = base(work, name, s);
  const code = compiled(work, name, build, s);
  switch (b.runner) {
    case 'node':
      return [node, [...(b.flags ?? []), join(HERE, 'js', 'node-run.cjs'), `${file}.js`]];
    case 'wasm':
      return [node, [join(HERE, 'js', 'wasm-run.mjs'), `${code}.wasm`]];
    case 'ign':
      return [node, ['--conditions=ctk-source', '--stack-size=4000', join(HERE, 'js', 'ign-run.ts'), `${file}.listing`, `${file}.js`]];
    case 'native':
      return [join(nativeDir(work), 'ctkc-wasi'), [`${code}.so`, 'program']];
  }
}

/** one run of a build of a workload: its wall time, the runner's own time, and what it printed */
export function runJs(work: string, name: string, build: string, s: Size, node: string, timeout = 600_000): JsRun {
  const [cmd, args] = jsCommand(work, name, build, s, node);
  const t0 = process.hrtime.bigint();
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout, maxBuffer: 1 << 26, env: { ...process.env, NODE_OPTIONS: '' } });
  const ns = Number(process.hrtime.bigint() - t0);
  if (r.error) throw r.error;
  const lines = (r.stderr ?? '').split('\n');
  const run = lines.find(l => l.startsWith('run_ns '));
  const gc = lines.find(l => /^gc \d+$/.test(l));
  const other = lines.filter(l => l && !l.startsWith('run_ns ') && !/^gc \d+$/.test(l));
  if (r.status !== 0 || r.signal) throw new Error(`exit ${r.status ?? r.signal}${other.length ? `: ${other.slice(0, 3).join(' ')}` : ''}`);
  return { ns, ...(run ? { run_ns: Number(run.slice(7)) } : {}), ...(gc ? { gc: Number(gc.slice(3)) } : {}), out: (r.stdout ?? '').replace(/\n$/, '') };
}

// a workload's build process (buildJs): the job as its one argument
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) buildWorkload(JSON.parse(process.argv[2]!) as BuildJob, s => void process.stderr.write(`${s}\n`));
