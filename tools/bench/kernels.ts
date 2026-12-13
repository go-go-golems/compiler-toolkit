// kernels.ts — the kernel workloads: apps/wasm/bench's thirteen C programs, each exporting `bench_run(n)`. Their
// builds (KERNEL_BUILDS), built into the work directory, and their two engines:
//
//   host     the build as a shared object, loaded by apps/wasm/bench's driver (bench-native): W untimed calls, then
//            C timed calls of bench_run(n) at the desktop n (benchmarks.ts); the round's sample is their median
//   p4model  the module compiled by apps/wasm's RV32 backend and run on packages/rv32's emulator with the P4 cycle
//            model (CycleModel(P4_V1), the board's memory map), at the P4 sizes (bench/p4.ts) and n = P4 n / div;
//            the sample is the call's cycles, after a warm-up call at n = 1. Deterministic: one round is enough.
//
// Work directory (--work, default tools/bench/out):
//   base/                apps/wasm/bench/build.ts's outputs: <k>.wasm, <k>.simd.wasm, <k>.so (clang), <k>.novec.so,
//                        bench-native, and the self-tests (run there)
//   ctkc/<k>.mid         ctk-c's program in mid (apps/c/src/run/midfile.ts; freestanding: bench_run exported)
//   <build>/<k>.so       gcc's object, or our backend's (runtime/libctkwasm.so beside them)
//   p4/<module>/<k>.wasm the P4-sized modules (clang -D… of p4.ts; ctk-c's, with the same defines, are <k>.mid)

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CycleModel, P4_V1 } from '@go-go-golems/rv32';
import { benchmarks } from '../../apps/wasm/bench/benchmarks.ts';
import type { Benchmark } from '../../apps/wasm/bench/benchmarks.ts';
import { p4Benchmarks, p4Defines } from '../../apps/wasm/bench/p4.ts';
import { benchDir, build as buildBase, findTools, nativeCflags, run, toolVersions, warnings, wasmCflags, wasmLdflags } from '../../apps/wasm/bench/build.ts';
import { buildRuntime, compileToSo } from '@go-go-golems/ctk-run/native';
import { compileRv32Image } from '../../apps/wasm/src/rv32/compile.ts';
import { EmuRuntime, P4_LAYOUT, compileRv32Mid } from '@go-go-golems/ctk-backend/rv32';
import type { EmuLayout } from '@go-go-golems/ctk-backend/rv32';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { compile as ctkc } from '../../apps/c/src/index.ts';
import { compile, roundTrip } from '@go-go-golems/ctk-wasm';
import { fileResolver } from '../../apps/c/src/front/resolve.ts';
import { readProgram, writeProgram } from '../../apps/c/src/run/midfile.ts';
import type { MidProgram } from '@go-go-golems/ctk-mid';

export const KERNELS: readonly Benchmark[] = benchmarks;

/** where a build's module comes from: clang's wasm32 module, the -msimd128 one, or ctk-c's */
export type ModuleKind = 'clang' | 'clang-simd' | 'ctkc';

export interface KernelBuild {
  /** a native shared object of the C: the compiler and flags (clang's are build.ts's own, in base/) */
  native?: { cc: 'clang' | 'gcc'; novec?: boolean };
  /** a module, compiled by our backend for this machine (host) or for RV32 (p4model) */
  module?: ModuleKind;
  /** our backend's options: explicit bounds checks; the loop vectorizer off */
  checked?: boolean;
  vectorize?: boolean;
  /** the module after Wasm → mid → Wasm first (the structurizer's round trip, packages/backend/src/wasm) */
  roundtrip?: boolean;
}

export const KERNEL_BUILDS: Record<string, KernelBuild> = {
  clang: { native: { cc: 'clang' } },
  'clang-novec': { native: { cc: 'clang', novec: true } },
  gcc: { native: { cc: 'gcc' } },
  ours: { module: 'clang' },
  'ours-checked': { module: 'clang', checked: true },
  'ours-novec': { module: 'clang', vectorize: false },
  'ours+simd': { module: 'clang-simd' },
  'ours-checked+simd': { module: 'clang-simd', checked: true },
  ctkc: { module: 'ctkc' },
  'ctkc-checked': { module: 'ctkc', checked: true },
  'ours-rt': { module: 'clang', roundtrip: true },
  'ours-rt+simd': { module: 'clang-simd', roundtrip: true },
  'ctkc-rt': { module: 'ctkc', roundtrip: true },
};

/**
 * a build's module as the backend gets it. The -rt builds go through the structurizer first: a Wasm module is
 * round-tripped (Wasm → mid → Wasm), ctk-c's program in mid is emitted as Wasm (mid → Wasm), and the backend then
 * reads the Wasm.
 */
const asBuilt = (b: KernelBuild, m: Uint8Array | MidProgram): Uint8Array | MidProgram =>
  !b.roundtrip ? m : m instanceof Uint8Array ? roundTrip(m).bytes : wasmBinary(m);

/** a build given as a directory of prebuilt objects (--extra NAME=DIR: DIR/<k>.so, the driver's contract) */
export interface Extra {
  name: string;
  dir: string;
}



/** the shared object a host run of `build` loads for kernel `k` */
export function soPath(work: string, build: string, k: string, extras: readonly Extra[] = []): string {
  const x = extras.find(e => e.name === build);
  if (x) return join(x.dir, `${k}.so`);
  const b = KERNEL_BUILDS[build];
  if (!b) throw new Error(`unknown build ${build}`);
  if (b.native?.cc === 'clang') return join(work, 'base', `${k}${b.native.novec ? '.novec' : ''}.so`);
  return join(work, build, `${k}.so`);
}

// ctk-c's modules are programs in mid (apps/c/src/run/midfile.ts), which the backends compile with no Wasm binary in
// between; clang's are Wasm binaries
const modulePath = (work: string, m: ModuleKind, k: string) =>
  m === 'ctkc' ? join(work, 'ctkc', `${k}.mid`) : join(work, 'base', `${k}${m === 'clang-simd' ? '.simd' : ''}.wasm`);

function ctkcModule(k: string, defines: Record<string, string> = {}): MidProgram {
  const file = join(benchDir, 'src', `${k}.c`);
  return ctkc(readFileSync(file, 'utf8'), file, { resolve: fileResolver([]), defines }).program;
}

/** a module file: a Wasm binary, or ctk-c's program in mid */
const loadModule = (file: string): Uint8Array | MidProgram => (file.endsWith('.mid') ? readProgram(file) : new Uint8Array(readFileSync(file)));

/** build what the host runs of these builds: base/ always (the driver, clang's objects, the self-tests), then the rest */
export function buildKernels(work: string, builds: readonly string[], kernels: readonly string[], log: (s: string) => void): Record<string, string> {
  const base = buildBase({ only: kernels, out: join(work, 'base'), log });
  const tools: Record<string, string> = { clang: base.versions.clang, 'rust-lld': base.versions.rustLld.replace(/ \(.*\)$/, ''), node: process.versions.node };
  const wanted = builds.map(b => [b, KERNEL_BUILDS[b]] as const).filter(([, b]) => b);
  if (wanted.some(([, b]) => b!.module === 'ctkc')) {
    mkdirSync(join(work, 'ctkc'), { recursive: true });
    for (const k of kernels) writeProgram(modulePath(work, 'ctkc', k), ctkcModule(k));
    log(`build: ctk-c's modules of ${kernels.length} kernels`);
  }
  const lib = buildRuntime(join(work, 'runtime'));
  for (const [name, b] of wanted) {
    if (b!.native?.cc === 'clang') continue; // in base/
    mkdirSync(join(work, name), { recursive: true });
    const t0 = performance.now();
    for (const k of kernels) {
      const so = soPath(work, name, k);
      if (b!.native) {
        const src = join(benchDir, 'src', `${k}.c`);
        run(process.env['GCC'] ?? 'gcc', [...nativeCflags, ...warnings, '-o', so, src]);
      } else {
        // the driver instantiates a kernel with no imports (ctkw_init_standalone): none can throw
        const input = asBuilt(b!, loadModule(modulePath(work, b!.module!, k)));
        compileToSo(input instanceof Uint8Array ? compile(input, undefined, { importsThrow: false }) : input, so, lib, { checked: !!b!.checked, vectorize: b!.vectorize !== false, cExports: true, initSymbol: 'bench_init', name: `${k}-${name}` });
      }
    }
    log(`build: ${name}, ${kernels.length} objects, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  }
  if (wanted.some(([, b]) => b!.native?.cc === 'gcc')) tools['gcc'] = run(process.env['GCC'] ?? 'gcc', ['--version']).split('\n')[0]!.trim();
  return tools;
}

/** the versions of the tools base/ was built with, without building */
export function kernelTools(): Record<string, string> {
  const v = toolVersions(findTools());
  return { clang: v.clang, 'rust-lld': v.rustLld.replace(/ \(.*\)$/, ''), node: process.versions.node };
}

export interface HostRun {
  checksum: string;
  median_ns: number;
  min_ns: number;
  init_ns?: number;
  times_ns: number[];
}

/** one host round of a kernel: a fresh driver process, `warmup` untimed calls, then `calls` timed ones */
export function runHost(work: string, so: string, k: string, calls: number, warmup: number): HostRun {
  const b = KERNELS.find(x => x.name === k)!;
  if (!existsSync(so)) throw new Error(`no ${so}`);
  const out = execFileSync(join(work, 'base', 'bench-native'), [so, String(b.n), '--runs', String(calls), '--warmup', String(warmup), '--result', b.result, '--name', k], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 1 << 24,
  });
  return JSON.parse(out) as HostRun;
}

// ------------------------------------------------------------------ p4model

/** code in PSRAM above the memories, as the board's code arena (CTK-007 scripts 71, 81) */
const BOARD_LAYOUT: EmuLayout = { ...P4_LAYOUT, code: [0x4b000000, 0x4c000000], mems: [0x48000000, 0x4b000000] };

/** a P4-sized module of kernel `k`: clang's (with or without -msimd128) or ctk-c's, with p4.ts's size defines */
export function p4Module(work: string, m: ModuleKind, k: string): Uint8Array | MidProgram {
  const pb = p4Benchmarks.find(x => x.name === k)!;
  const dir = join(work, 'p4', m);
  const file = join(dir, `${k}.${m === 'ctkc' ? 'mid' : 'wasm'}`);
  mkdirSync(dir, { recursive: true });
  if (m === 'ctkc') writeProgram(file, ctkcModule(k, Object.fromEntries(Object.entries(pb.defines ?? {}).map(([d, v]) => [d, String(v)]))));
  else {
    const t = findTools();
    const obj = `${file}.o`;
    const flags = m === 'clang-simd' ? [...wasmCflags, '-msimd128'] : wasmCflags;
    run(t.clang, [...flags, ...warnings, ...p4Defines(pb), '-c', join(benchDir, 'src', `${k}.c`), '-o', obj]);
    run(t.rustLld, [...wasmLdflags, '-o', file, obj]);
  }
  return loadModule(file);
}

export interface ModelRun {
  n: number;
  checksum: string;
  cycles: number;
  instret: number;
  code_bytes: number;
}

/** kernel `k` of `build` on the P4 cycle model at n = max(1, round(P4 n / div)) */
export function runP4Model(work: string, build: string, k: string, div: number): ModelRun {
  const b = KERNEL_BUILDS[build];
  if (!b?.module) throw new Error(`${build}: p4model runs builds of a module (ours, ours+simd, ctkc …)`);
  const pb = p4Benchmarks.find(x => x.name === k)!;
  const n = Math.max(1, Math.round(pb.n / div));
  const mod = asBuilt(b, p4Module(work, b.module, k));
  const out = mod instanceof Uint8Array ? compileRv32Image(mod) : compileRv32Mid(mod.module, mod.ir);
  const rt = new EmuRuntime({ checks: false, layout: BOARD_LAYOUT });
  rt.stepLimit = 6e9;
  const cm = new CycleModel(rt.m, P4_V1);
  rt.exec = l => cm.run(l);
  const inst = rt.instantiate(out.image, () => undefined);
  const fn = inst.exports.get('bench_run');
  if (!fn || fn.kind !== 'func') throw new Error(`${k}: no bench_run`);
  if (n > 1) rt.call(fn.value, [1n]);
  const c0 = cm.counters();
  const [res] = rt.call(fn.value, [BigInt(n)]) as bigint[];
  const c1 = cm.counters();
  const checksum = pb.result === 'i64' ? BigInt.asUintN(64, res!).toString() : String(Number(BigInt.asUintN(32, res!)));
  return { n, checksum, cycles: c1.cycles - c0.cycles, instret: c1.instret - c0.instret, code_bytes: out.assembled.bytes.length };
}

/** the host checksum of kernel `k` at the P4 size and n: clang -O2 natively, the reference for p4model */
export function p4HostChecksum(work: string, k: string, n: number): string {
  const pb = p4Benchmarks.find(x => x.name === k)!;
  const dir = join(work, 'p4', 'host');
  mkdirSync(dir, { recursive: true });
  const so = join(dir, `${k}.so`);
  run(findTools().clang, [...nativeCflags, ...warnings, ...p4Defines(pb), '-o', so, join(benchDir, 'src', `${k}.c`)]);
  const out = execFileSync(join(work, 'base', 'bench-native'), [so, String(n), '--runs', '1', '--warmup', '0', '--result', pb.result], { encoding: 'utf8' });
  return (JSON.parse(out) as { checksum: string }).checksum;
}

export const workloadOf = (k: string) => `kernel/${k}`;

