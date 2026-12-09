// js.ts — the JS workloads (CTK-JS-008, its design-doc/01): apps/js/bench's JavaScript kernels, compiled whole by
// apps/js and timed against node 22.23.5 at V8's tiers. Every build runs one process per sample, and the sample is its
// wall time; each runner but the native one also reports the time of the program alone inside the process (`run_ns`
// on standard error, kept in the cell's `detail.run_ns`):
//
//   node            node 22.23.5, all of V8's tiers (Ignition, Sparkplug, TurboFan; this node has no Maglev)
//   node-sparkplug  node --max-opt=1: Ignition and Sparkplug, V8's baseline compiler
//   node-jitless    node --jitless: Ignition only
//   ours            the whole program compiled by our native backend, run by apps/c's WASI host (ctkc-wasi)
//   ours-wasm       the whole program as Wasm on node 22.23.5's engine (Liftoff, then TurboFan), with node:wasi
//   ign             apps/js's ign interpreter, in node 22.23.5, at a smaller n (the kernel's `ign`)
//
// The node builds run a program as apps/js's capture does (js/node-run.cjs); every node is the one that captures,
// node v22.23.5, never the machine's. A kernel is `apps/js/bench/<name>.js`, whose `run(n)` the program calls with
// `const N = <n>;` put before the file; each size is its own program, captured (node's output is the expected one)
// and compiled whole. Work directory: js/<kernel>-<n>.{js,listing,stdout,wasm,so}, js/native/ (the WASI host).

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NODE_RELEASE, V8_VERSION, capture, captureNode, compileWhole, importProgram, translate } from '@go-go-golems/ctk-js';
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm';
import { WASM3, optimizeMid } from '@go-go-golems/ctk-mid';
import { buildWasiHost, compileNative } from '@go-go-golems/ctk-c/run/native';
import { installNode22 } from '../../apps/js/tools/node22.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
export const JS_KERNEL_DIR = resolve(HERE, '../../apps/js/bench');

export interface JsKernel {
  name: string;
  /** the timed size; `ign` the interpreter's (smaller: run times are scaled by n / ign); `check` the checks' */
  n: number;
  ign: number;
  check: number;
}

// sizes (design-doc/01 §4): n for about 0.3-2 s of full node, or, for the kernels that allocate, for at most about
// 600 MB of ours' arena (no collector before CTK-JS-005); ign n for one or two seconds of the interpreter
export const JS_KERNELS: readonly JsKernel[] = [
  { name: 'fib', n: 2000, ign: 8, check: 2 },
  { name: 'loop', n: 100_000_000, ign: 200_000, check: 1000 },
  { name: 'gcd', n: 3_000_000, ign: 20_000, check: 100 },
  { name: 'collatz', n: 1_000_000, ign: 3000, check: 50 },
  { name: 'primes', n: 2_000_000, ign: 2000, check: 50 },
  { name: 'mandel', n: 900, ign: 16, check: 2 },
  { name: 'series', n: 5_000_000, ign: 100_000, check: 100 },
  { name: 'strbuild', n: 30_000, ign: 200, check: 5 },
  { name: 'numstr', n: 2_000_000, ign: 10_000, check: 50 },
  { name: 'closures', n: 3_000_000, ign: 30_000, check: 50 },
  { name: 'trycatch', n: 3_000_000, ign: 30_000, check: 50 },
  { name: 'strsearch', n: 100_000, ign: 5000, check: 20 },
  // the cost of starting each build's process: no work, `console.log(0)`
  { name: 'startup', n: 0, ign: 0, check: 0 },
];

export type JsRunner = 'node' | 'native' | 'wasm' | 'ign';
export interface JsBuild {
  runner: JsRunner;
  /** V8 flags of a node build */
  flags?: string[];
  what: string;
}

export const JS_BUILDS: Record<string, JsBuild> = {
  node: { runner: 'node', flags: [], what: 'node 22.23.5: Ignition, Sparkplug, TurboFan' },
  'node-sparkplug': { runner: 'node', flags: ['--max-opt=1'], what: 'node 22.23.5 --max-opt=1: Ignition and Sparkplug' },
  'node-jitless': { runner: 'node', flags: ['--jitless'], what: 'node 22.23.5 --jitless: Ignition' },
  ours: { runner: 'native', what: 'the whole program, natively (our backend; apps/c\'s WASI host)' },
  'ours-wasm': { runner: 'wasm', what: 'the whole program as Wasm on node 22.23.5 (Liftoff, then TurboFan)' },
  ign: { runner: 'ign', what: 'the ign interpreter in node 22.23.5, at a smaller n' },
};

export const jsKernel = (name: string): JsKernel => {
  const k = JS_KERNELS.find(x => x.name === name);
  if (!k) throw new Error(`no JS kernel ${name}`);
  return k;
};

/** the size a build of a kernel runs at: the check size in checks, the interpreter's for ign, else n */
export const jsSize = (k: JsKernel, build: string, check: boolean): number => (check ? k.check : build === 'ign' ? k.ign : k.n);

const base = (work: string, kernel: string, n: number) => join(work, 'js', `${kernel}-${n}`);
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
export function buildJs(work: string, kernels: readonly string[], builds: readonly string[], check: boolean, log: (s: string) => void): Record<string, string> {
  node22(true);
  mkdirSync(join(work, 'js'), { recursive: true });
  const host = builds.includes('ours') ? buildWasiHost(nativeDir(work)) : null;
  for (const name of kernels) {
    const k = jsKernel(name);
    const sizes = new Map<number, Set<string>>();
    for (const b of builds) {
      const n = jsSize(k, b, check);
      if (!sizes.has(n)) sizes.set(n, new Set());
      sizes.get(n)!.add(b);
    }
    for (const [n, bs] of sizes) {
      const file = base(work, name, n);
      const source = `const N = ${n};\n${readFileSync(join(JS_KERNEL_DIR, `${name}.js`), 'utf8')}`;
      writeFileSync(`${file}.js`, source);
      const t0 = Date.now();
      const cap = capture(`${file}.js`, { timeout: 600_000 });
      if (cap.status !== 0) throw new Error(`js/${name} at n = ${n}: the capture failed: ${cap.stderr.trim().split('\n').slice(-1)[0]}`);
      writeFileSync(`${file}.listing`, cap.listing, 'latin1');
      writeFileSync(`${file}.stdout`, cap.stdout);
      const done: string[] = [`captured in ${Date.now() - t0} ms`];
      if (bs.has('ours') || bs.has('ours-wasm')) {
        const t1 = Date.now();
        const { module, skipped } = translate(importProgram(cap.listing, source));
        if (skipped.length) throw new Error(`js/${name}: not translated: ${skipped.map(s => s.error.message).join('; ')}`);
        const p = compileWhole(module);
        if (p.rejected.size) throw new Error(`js/${name}: does not compile whole: ${[...p.rejected].map(([f, why]) => `${f}: ${why}`).join('; ')}`);
        if (bs.has('ours-wasm')) {
          const ir = p.ir.clone();
          optimizeMid(ir);
          writeFileSync(`${file}.wasm`, encode(emitModule(p.shell, ir).module));
        }
        if (bs.has('ours')) compileNative({ module: p.shell, ir: p.ir, features: WASM3 }, `${file}.so`, nativeDir(work));
        done.push(`compiled whole in ${Date.now() - t1} ms (${p.compiled.length} functions)`);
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
  switch (b.runner) {
    case 'node':
      return [node, [...(b.flags ?? []), join(HERE, 'js', 'node-run.cjs'), `${file}.js`]];
    case 'wasm':
      return [node, ['--no-warnings', join(HERE, 'js', 'wasm-run.mjs'), `${file}.wasm`]];
    case 'ign':
      return [node, ['--conditions=ctk-source', '--stack-size=4000', join(HERE, 'js', 'ign-run.ts'), `${file}.listing`, `${file}.js`]];
    case 'native':
      return [join(nativeDir(work), 'ctkc-wasi'), [`${file}.so`, 'program']];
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
