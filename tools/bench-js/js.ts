// js.ts — the JS workloads (CTK-JS-008, its design-doc/01): apps/js/bench's JavaScript kernels, compiled whole by
// apps/js and timed against node 22.23.5 at V8's tiers. Every build runs one process per sample, and the sample is its
// wall time; each runner but the native one also reports the time of the program alone inside the process (`run_ns`
// on standard error, kept in the cell's `detail.run_ns`):
//
//   node            node 22.23.5, all of V8's tiers (Ignition, Sparkplug, TurboFan; this node has no Maglev)
//   node-sparkplug  node --max-opt=1: Ignition and Sparkplug, V8's baseline compiler
//   node-jitless    node --jitless: Ignition only
//   ours            the whole program compiled by our native backend, run by apps/wasm's WASI host (ctkc-wasi)
//   ours-wasm       the whole program as Wasm on node 22.23.5's engine (Liftoff, then TurboFan), fd_write in JS
//   ign             apps/js's ign interpreter, in node 22.23.5, at a smaller n (the kernel's `ign`)
//   ours-pgo        ours, compiled with the profile of a training run (CTK-JS-014): the kernel at its training size
//                   (`train`, never the timed size) on the ign interpreter, recorded (apps/js's profile.ts)
//   ours-pgo-wasm   the same as Wasm
//
// The node builds run a program as apps/js's capture does (js/node-run.cjs); every node is the one that captures,
// node v22.23.5, never the machine's. A kernel is `apps/js/bench/<name>.js`, whose `run(n)` the program calls with
// `const N = <n>;` put before the file; each size is its own program, captured (node's output is the expected one)
// and compiled whole. Work directory: js/<kernel>-<n>.{js,listing,stdout,wasm,so}, js/<kernel>-<n>.pgo.{wasm,so} (the
// profiled builds), js/<kernel>-<train>.profile.json and .profile.txt (a training run's profile), js/native/ (the WASI
// host).

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NODE_RELEASE, V8_VERSION, capture, captureNode, compileWhole, describeMatch, describeProfile, importProgram, recordProfile, translate, writeProfile } from '@go-go-golems/ctk-js';
import type { Profile } from '@go-go-golems/ctk-js';
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm';
import { WASM3, optimizeMid } from '@go-go-golems/ctk-mid';
import { buildWasiHost, compileNative } from '@go-go-golems/ctk-wasm/run/native';
import { installNode22 } from '../../apps/js/tools/node22.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
export const JS_KERNEL_DIR = resolve(HERE, '../../apps/js/bench');

export interface JsKernel {
  name: string;
  /** the timed size; `ign` the interpreter's (smaller: run times are scaled by n / ign); `check` the checks'; `train`
   * the training run's, whose profile the profiled builds are compiled with (never n; null: no training, the startup
   * program) */
  n: number;
  ign: number;
  check: number;
  train: number | null;
}

// sizes (design-doc/01 §4): n for about 0.3-2 s of full node, or, for the kernels that allocate, for at most about
// 600 MB of ours' arena (no collector before CTK-JS-005); ign n for one or two seconds of the interpreter; train n
// (CTK-JS-014) about half the interpreter's, a size of its own: under a second of recording each. series' is past
// 46341, where (k + 1) * (k + 1) leaves int32 (CTK-JS-012 §2.4): a training run below it records Smi results there
export const JS_KERNELS: readonly JsKernel[] = [
  { name: 'fib', n: 2000, ign: 8, check: 2, train: 4 },
  { name: 'loop', n: 100_000_000, ign: 200_000, check: 1000, train: 100_000 },
  { name: 'gcd', n: 3_000_000, ign: 20_000, check: 100, train: 10_000 },
  { name: 'collatz', n: 1_000_000, ign: 3000, check: 50, train: 1500 },
  { name: 'primes', n: 2_000_000, ign: 2000, check: 50, train: 1000 },
  { name: 'mandel', n: 900, ign: 16, check: 2, train: 8 },
  { name: 'series', n: 5_000_000, ign: 100_000, check: 100, train: 50_000 },
  { name: 'strbuild', n: 30_000, ign: 200, check: 5, train: 100 },
  { name: 'numstr', n: 2_000_000, ign: 10_000, check: 50, train: 5000 },
  { name: 'closures', n: 3_000_000, ign: 30_000, check: 50, train: 15_000 },
  { name: 'trycatch', n: 3_000_000, ign: 30_000, check: 50, train: 15_000 },
  { name: 'strsearch', n: 100_000, ign: 5000, check: 20, train: 2500 },
  // objects and arrays (CTK-JS-007): named properties of plain objects, a scheduler of tasks with prototype methods,
  // double fields, and elements of small integers and doubles
  { name: 'props', n: 40_000_000, ign: 40_000, check: 50, train: 20_000 },
  { name: 'sched', n: 30_000_000, ign: 40_000, check: 50, train: 20_000 },
  { name: 'nbody', n: 3_000_000, ign: 4000, check: 10, train: 2000 },
  { name: 'arrays', n: 40_000, ign: 40, check: 2, train: 5 },
  // the cost of starting each build's process: no work, `console.log(0)`
  { name: 'startup', n: 0, ign: 0, check: 0, train: null },
];

export type JsRunner = 'node' | 'native' | 'wasm' | 'ign';
export interface JsBuild {
  runner: JsRunner;
  /** V8 flags of a node build */
  flags?: string[];
  /** compiled with the profile of a training run (CTK-JS-014) */
  profiled?: boolean;
  what: string;
}

export const JS_BUILDS: Record<string, JsBuild> = {
  node: { runner: 'node', flags: [], what: 'node 22.23.5: Ignition, Sparkplug, TurboFan' },
  'node-sparkplug': { runner: 'node', flags: ['--max-opt=1'], what: 'node 22.23.5 --max-opt=1: Ignition and Sparkplug' },
  'node-jitless': { runner: 'node', flags: ['--jitless'], what: 'node 22.23.5 --jitless: Ignition' },
  ours: { runner: 'native', what: 'the whole program, natively (our backend; apps/c\'s WASI host)' },
  'ours-wasm': { runner: 'wasm', what: 'the whole program as Wasm on node 22.23.5 (Liftoff, then TurboFan)' },
  ign: { runner: 'ign', what: 'the ign interpreter in node 22.23.5, at a smaller n' },
  'ours-pgo': { runner: 'native', profiled: true, what: 'ours, compiled with the profile of a training run at the kernel\'s train n' },
  'ours-pgo-wasm': { runner: 'wasm', profiled: true, what: 'ours-wasm, compiled with the profile of a training run at the kernel\'s train n' },
};
/** the builds a run makes when none are named: every one (the profiled builds since CTK-JS-014's guarded code) */
export const DEFAULT_JS_BUILDS: readonly string[] = Object.keys(JS_BUILDS);

export const jsKernel = (name: string): JsKernel => {
  const k = JS_KERNELS.find(x => x.name === name);
  if (!k) throw new Error(`no JS kernel ${name}`);
  return k;
};

/** the size a build of a kernel runs at: the check size in checks, the interpreter's for ign, else n */
export const jsSize = (k: JsKernel, build: string, check: boolean): number => (check ? k.check : build === 'ign' ? k.ign : k.n);

const base = (work: string, kernel: string, n: number) => join(work, 'js', `${kernel}-${n}`);
/** a build's compiled program (`.so`, `.wasm`): the profiled builds' have their own */
const compiled = (work: string, kernel: string, build: string, n: number) => `${base(work, kernel, n)}${JS_BUILDS[build]?.profiled ? '.pgo' : ''}`;
/** a training run's profile */
export const profileFile = (work: string, kernel: string, train: number) => `${base(work, kernel, train)}.profile.json`;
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

/**
 * Build what the JS builds need at each size they run at: the program, its capture (listing and node's output), and
 * for ours and ours-wasm the program compiled whole (a shared object, a Wasm module). Always built anew: the compiler
 * may have changed since.
 */
/** the kernel at one size: its program and capture (listing, node's output) in the work directory */
function captureKernel(work: string, name: string, n: number): { source: string; listing: string; stdout: string; ms: number } {
  const file = base(work, name, n);
  const source = `const N = ${n};\n${readFileSync(join(JS_KERNEL_DIR, `${name}.js`), 'utf8')}`;
  writeFileSync(`${file}.js`, source);
  const t0 = Date.now();
  const cap = capture(`${file}.js`, { timeout: 600_000 });
  if (cap.status !== 0) throw new Error(`js/${name} at n = ${n}: the capture failed: ${cap.stderr.trim().split('\n').slice(-1)[0]}`);
  writeFileSync(`${file}.listing`, cap.listing, 'latin1');
  writeFileSync(`${file}.stdout`, cap.stdout);
  return { source, listing: cap.listing, stdout: cap.stdout, ms: Date.now() - t0 };
}

/**
 * A training run (CTK-JS-014): the kernel at size `train`, captured, run on the ign interpreter with a recorder; its
 * output must be node's. Writes the profile (`<kernel>-<train>.profile.json`) and its text (`.profile.txt`).
 */
export function trainJs(work: string, name: string, train: number, log: (s: string) => void): Profile {
  mkdirSync(join(work, 'js'), { recursive: true });
  const cap = captureKernel(work, name, train);
  const { module, skipped } = translate(importProgram(cap.listing, cap.source));
  if (skipped.length) throw new Error(`js/${name}: not translated: ${skipped.map(s => s.error.message).join('; ')}`);
  let out = '';
  const global = Object.create(globalThis, { console: { value: { log: (...a: unknown[]) => void (out += `${a.map(String).join(' ')}\n`) } } }) as object;
  const t0 = Date.now();
  const profile = recordProfile(module, { global, write: t => void (out += t), label: `js/${name} n=${train}` });
  if (out !== cap.stdout) throw new Error(`js/${name}: the training run at n = ${train} printed ${JSON.stringify(out)}, node ${JSON.stringify(cap.stdout)}`);
  writeFileSync(profileFile(work, name, train), writeProfile(profile));
  writeFileSync(profileFile(work, name, train).replace(/\.json$/, '.txt'), `${describeProfile(profile)}\n`);
  log(`train: js/${name} n=${train}: recorded in ${Date.now() - t0} ms, ${Object.keys(profile.functions).length} functions`);
  return profile;
}

/** the training size of a kernel: `trainN` when given (a sensitivity run), else its table's */
export const trainSize = (k: JsKernel, trainN?: number): number | null => (k.train === null ? null : (trainN ?? k.train));

export function buildJs(work: string, kernels: readonly string[], builds: readonly string[], check: boolean, log: (s: string) => void, opts: { trainN?: number } = {}): Record<string, string> {
  node22(true);
  mkdirSync(join(work, 'js'), { recursive: true });
  const host = builds.some(b => JS_BUILDS[b]?.runner === 'native') ? buildWasiHost(nativeDir(work)) : null;
  for (const name of kernels) {
    const k = jsKernel(name);
    const sizes = new Map<number, Set<string>>();
    for (const b of builds) {
      const n = jsSize(k, b, check);
      if (!sizes.has(n)) sizes.set(n, new Set());
      sizes.get(n)!.add(b);
    }
    // the profiled builds' training run, once per kernel, at its training size: never the size they run at
    const train = trainSize(k, opts.trainN);
    const profiled = [...sizes].filter(([, bs]) => [...bs].some(b => JS_BUILDS[b]!.profiled));
    for (const [n] of profiled) if (train === n && n !== 0) throw new Error(`js/${name}: trained at n = ${n}, the size it runs at (a training size must be its own)`);
    const profile = profiled.length && train !== null ? trainJs(work, name, train, log) : null;
    for (const [n, bs] of sizes) {
      const cap = captureKernel(work, name, n);
      const done: string[] = [`captured in ${cap.ms} ms`];
      for (const withProfile of [false, true]) {
        const these = [...bs].filter(b => !!JS_BUILDS[b]!.profiled === withProfile && JS_BUILDS[b]!.runner !== 'node' && JS_BUILDS[b]!.runner !== 'ign');
        if (!these.length) continue;
        const t1 = Date.now();
        const { module, skipped } = translate(importProgram(cap.listing, cap.source));
        if (skipped.length) throw new Error(`js/${name}: not translated: ${skipped.map(s => s.error.message).join('; ')}`);
        const p = compileWhole(module, withProfile && profile ? { profile } : {});
        if (p.rejected.size) throw new Error(`js/${name}: does not compile whole: ${[...p.rejected].map(([f, why]) => `${f}: ${why}`).join('; ')}`);
        for (const b of these) {
          const file = compiled(work, name, b, n);
          if (JS_BUILDS[b]!.runner === 'wasm') {
            const ir = p.ir.clone();
            optimizeMid(ir);
            writeFileSync(`${file}.wasm`, encode(emitModule(p.shell, ir).module));
          } else compileNative({ module: p.shell, ir: p.ir.clone(), features: WASM3 }, `${file}.so`, nativeDir(work));
        }
        done.push(`compiled whole${withProfile ? ` with the profile of n = ${train}` : ''} in ${Date.now() - t1} ms (${p.compiled.length} functions${p.profile ? `; ${describeMatch(p.profile)}` : ''})`);
      }
      log(`build: js/${name} n=${n}: ${done.join(', ')}`);
    }
  }
  return { ...jsTools(), ...(host ? { 'ctkc-wasi': host } : {}) };
}

export interface JsRun {
  /** wall time of the process */
  ns: number;
  /** what the runner measured inside the process (none for the native build) */
  run_ns?: number;
  /** what the program printed, its last newline removed */
  out: string;
}

/** node's output at that size, from the build's capture */
export function jsExpected(work: string, kernel: string, n: number): string {
  const f = `${base(work, kernel, n)}.stdout`;
  if (!existsSync(f)) throw new Error(`js/${kernel} at n = ${n} is not built (bench.ts build --workloads js/${kernel})`);
  return readFileSync(f, 'utf8').replace(/\n$/, '');
}

/** the command of one run of a build */
export function jsCommand(work: string, kernel: string, build: string, n: number, node: string): [string, string[]] {
  const b = JS_BUILDS[build];
  if (!b) throw new Error(`no JS build ${build}`);
  const file = base(work, kernel, n);
  const code = compiled(work, kernel, build, n);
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

/** one run of a build of a kernel: its wall time, the runner's own time, and what it printed */
export function runJs(work: string, kernel: string, build: string, n: number, node: string, timeout = 600_000): JsRun {
  const [cmd, args] = jsCommand(work, kernel, build, n, node);
  const t0 = process.hrtime.bigint();
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout, maxBuffer: 1 << 26, env: { ...process.env, NODE_OPTIONS: '' } });
  const ns = Number(process.hrtime.bigint() - t0);
  if (r.error) throw r.error;
  const lines = (r.stderr ?? '').split('\n');
  const run = lines.find(l => l.startsWith('run_ns '));
  const other = lines.filter(l => l && !l.startsWith('run_ns '));
  if (r.status !== 0 || r.signal) throw new Error(`exit ${r.status ?? r.signal}${other.length ? `: ${other.slice(0, 3).join(' ')}` : ''}`);
  return { ns, ...(run ? { run_ns: Number(run.slice(7)) } : {}), out: (r.stdout ?? '').replace(/\n$/, '') };
}
