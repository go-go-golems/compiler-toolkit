// Builds the benchmark suite into out/ (ignored by git):
//
//   out/<name>.wasm          clang --target=wasm32 -O2 -nostdlib -c, linked by rust-lld -flavor wasm
//   out/<name>.simd.wasm     the same with -msimd128: clang's auto-vectorizer may then use 128-bit SIMD
//   out/<name>.so            the native shared object: clang -O2 -fPIC -shared (plus the flags below)
//   out/<name>.novec.so      the same without auto-vectorization (-fno-vectorize -fno-slp-vectorize)
//   out/<name>.selftest.so   the native build with -DBENCH_SELFTEST, for the known-answer tests
//   out/bench-native         the native driver (driver/native.c)
//   out/bench-wazero         the wazero harness (wazero/), built offline from the Go module cache
//
// Then it checks each module's imports and exports and runs the self-tests.
//
//   node apps/wasm/bench/build.ts [--only fib,sieve]

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { benchmarks } from './benchmarks.ts';

export const benchDir = dirname(fileURLToPath(import.meta.url));
export const outDir = join(benchDir, 'out');

/** Compiles to a wasm32 object. clang 18's default wasm CPU ("generic") enables sign-ext and mutable-globals only. */
export const wasmCflags = ['--target=wasm32', '-O2', '-nostdlib'];
/** The SIMD modules: clang may vectorize with the 128-bit SIMD proposal (the instructions only, no intrinsics). */
export const simdCflags = [...wasmCflags, '-msimd128'];
/** Links a module that exports bench_run and (by default) its memory, with no imports and no entry point. */
export const wasmLdflags = ['-flavor', 'wasm', '--no-entry', '--export=bench_run'];
/**
 * The native build. Beyond `-O2 -fPIC -shared`: `-nostdlib` and `-Wl,-z,defs`, so the object has no libc and every
 * call the compiler invents (memcpy, memset) must bind to the benchmark's own definitions, as in the wasm module;
 * `-fno-math-errno`, which is wasm32's default, so that sqrt is one instruction with no errno branch.
 */
export const nativeCflags = [
  '-O2', '-fPIC', '-shared', '-nostdlib', '-fno-math-errno', '-Wl,-z,defs',
  // AArch64 has fused multiply-add in its base set, and clang contracts a*b+c into it by default (gcc across statements
  // too): the f64 checksums would then differ from wasm's, which has no fused multiply-add. x86-64's baseline has no
  // FMA, so the flag would change nothing there and is left out.
  ...(process.arch === 'arm64' ? ['-ffp-contract=off'] : []),
];
/** The scalar native build: the wasm modules use no SIMD, so this is the fairer upper bound. */
export const novecCflags = [...nativeCflags, '-fno-vectorize', '-fno-slp-vectorize'];
export const warnings = ['-Wall', '-Wextra', '-Werror'];

export interface Tools {
  readonly clang: string;
  readonly rustLld: string;
  readonly go: string;
}

export interface ToolVersions {
  readonly clang: string;
  readonly rustLld: string;
  readonly go: string;
  readonly wazero: string;
  readonly node: string;
}

/** rust-lld from rustup: $RUST_LLD, else the `stable` toolchain's, else the first toolchain's that has one. */
export function findRustLld(): string {
  const fromEnv = process.env['RUST_LLD'];
  if (fromEnv) return fromEnv;
  const root = join(homedir(), '.rustup', 'toolchains');
  const rel = join('lib', 'rustlib', `${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}-unknown-linux-gnu`, 'bin', 'rust-lld');
  const toolchains = existsSync(root) ? readdirSync(root).sort() : [];
  const ordered = [...toolchains.filter((t) => t.startsWith('stable-')), ...toolchains];
  for (const t of ordered) {
    const p = join(root, t, rel);
    if (existsSync(p)) return p;
  }
  throw new Error(`rust-lld not found under ${root}/*/${rel}; set RUST_LLD`);
}

export function findTools(): Tools {
  return { clang: process.env['CLANG'] ?? 'clang', rustLld: findRustLld(), go: process.env['GO'] ?? 'go' };
}

/** Runs a command; on failure, throws with its output. */
export function run(
  cmd: string,
  args: readonly string[],
  opts: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): string {
  try {
    return execFileSync(cmd, args, { cwd: opts.cwd, env: opts.env ?? process.env, encoding: 'utf8', stdio: 'pipe' });
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; status?: number };
    throw new Error(
      `command failed (exit ${err.status}): ${cmd} ${args.join(' ')}\n${err.stdout ?? ''}${err.stderr ?? ''}`,
    );
  }
}

export function toolVersions(tools: Tools): ToolVersions {
  const goMod = readFileSync(join(benchDir, 'wazero', 'go.mod'), 'utf8');
  const wazero = /github\.com\/tetratelabs\/wazero (v\S+)/.exec(goMod)?.[1] ?? 'unknown';
  return {
    clang: run(tools.clang, ['--version']).split('\n')[0]!.trim(),
    rustLld: `${run(tools.rustLld, ['-flavor', 'wasm', '--version']).trim()} (${tools.rustLld})`,
    go: run(tools.go, ['version']).trim(),
    wazero,
    node: process.version,
  };
}

/** Reads an unsigned LEB128 at `pos`; returns the value and the position after it. */
function uleb(buf: Uint8Array, pos: number): [number, number] {
  let result = 0;
  let shift = 0;
  for (;;) {
    const b = buf[pos++]!;
    result += (b & 0x7f) * 2 ** shift;
    if ((b & 0x80) === 0) return [result, pos];
    shift += 7;
  }
}

export interface WasmShape {
  readonly imports: number;
  readonly exports: ReadonlyArray<{ readonly name: string; readonly kind: number }>;
}

/** The import count and the exports of a module (enough to check the benchmark contract). */
export function wasmShape(bytes: Uint8Array): WasmShape {
  const magic = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00];
  if (!magic.every((b, i) => bytes[i] === b)) throw new Error('not a wasm 1.0 module');
  let pos = 8;
  let imports = 0;
  const exports: Array<{ name: string; kind: number }> = [];
  while (pos < bytes.length) {
    const id = bytes[pos++]!;
    let size: number;
    [size, pos] = uleb(bytes, pos);
    const end = pos + size;
    if (id === 2) [imports] = uleb(bytes, pos);
    if (id === 7) {
      let count: number;
      let p: number;
      [count, p] = uleb(bytes, pos);
      for (let i = 0; i < count; i++) {
        let len: number;
        [len, p] = uleb(bytes, p);
        const name = new TextDecoder().decode(bytes.subarray(p, p + len));
        p += len;
        const kind = bytes[p++]!;
        [, p] = uleb(bytes, p);
        exports.push({ name, kind });
      }
    }
    pos = end;
  }
  return { imports, exports };
}

function checkModule(path: string): void {
  const shape = wasmShape(readFileSync(path));
  const has = (name: string, kind: number) => shape.exports.some((e) => e.name === name && e.kind === kind);
  if (shape.imports !== 0) throw new Error(`${path}: ${shape.imports} imports; a benchmark must import nothing`);
  if (!has('bench_run', 0)) throw new Error(`${path}: no exported function bench_run`);
  if (!has('memory', 2)) throw new Error(`${path}: no exported memory`);
}

export interface BuildOptions {
  readonly only?: readonly string[];
  readonly log?: (line: string) => void;
}

export interface BuildResult {
  readonly tools: Tools;
  readonly versions: ToolVersions;
  readonly names: readonly string[];
}

export function build(opts: BuildOptions = {}): BuildResult {
  const log = opts.log ?? ((line: string) => process.stderr.write(`${line}\n`));
  const tools = findTools();
  const versions = toolVersions(tools);
  const names = benchmarks.map((b) => b.name).filter((n) => !opts.only || opts.only.includes(n));
  const objDir = join(outDir, 'obj');
  mkdirSync(objDir, { recursive: true });

  log(`build: ${versions.clang}; ${versions.rustLld}`);
  for (const name of names) {
    const src = join(benchDir, 'src', `${name}.c`);
    const obj = join(objDir, `${name}.wasm.o`);
    const wasm = join(outDir, `${name}.wasm`);
    run(tools.clang, [...wasmCflags, ...warnings, '-c', src, '-o', obj]);
    run(tools.rustLld, [...wasmLdflags, '-o', wasm, obj]);
    checkModule(wasm);
    const simdObj = join(objDir, `${name}.simd.wasm.o`);
    const simdWasm = join(outDir, `${name}.simd.wasm`);
    run(tools.clang, [...simdCflags, ...warnings, '-c', src, '-o', simdObj]);
    run(tools.rustLld, [...wasmLdflags, '-o', simdWasm, simdObj]);
    checkModule(simdWasm);
    run(tools.clang, [...nativeCflags, ...warnings, '-o', join(outDir, `${name}.so`), src]);
    run(tools.clang, [...novecCflags, ...warnings, '-o', join(outDir, `${name}.novec.so`), src]);
    const selftest = join(outDir, `${name}.selftest.so`);
    run(tools.clang, [...nativeCflags, ...warnings, '-DBENCH_SELFTEST', '-o', selftest, src]);
  }
  log(`build: ${names.length} benchmarks → ${outDir}`);

  run(tools.clang, ['-O2', ...warnings, '-o', join(outDir, 'bench-native'), join(benchDir, 'driver', 'native.c')]);
  run(tools.go, ['build', '-o', join(outDir, 'bench-wazero'), '.'], {
    cwd: join(benchDir, 'wazero'),
    env: { ...process.env, GOFLAGS: '-mod=mod', GOPROXY: 'off' },
  });
  log('build: bench-native, bench-wazero');

  for (const name of names) {
    const out = run(join(outDir, 'bench-native'), [join(outDir, `${name}.selftest.so`), '--selftest']);
    const parsed = JSON.parse(out) as { selftest: { failures: number } | null };
    if (parsed.selftest && parsed.selftest.failures !== 0) throw new Error(`${name}: self-test failed: ${out}`);
    log(`selftest: ${name}: ${parsed.selftest ? 'ok' : 'none'}`);
  }
  return { tools, versions, names };
}

/** `--only a,b` → ['a', 'b']. */
export function parseOnly(argv: readonly string[]): string[] | undefined {
  const i = argv.indexOf('--only');
  if (i < 0) return undefined;
  const list = (argv[i + 1] ?? '').split(',').filter(Boolean);
  const unknown = list.filter((n) => !benchmarks.some((b) => b.name === n));
  if (unknown.length) throw new Error(`unknown benchmark(s): ${unknown.join(', ')}`);
  return list;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  build({ only: parseOnly(process.argv.slice(2)) });
}
