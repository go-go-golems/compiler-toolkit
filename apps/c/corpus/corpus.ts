// corpus.ts — the harness of the corpus runs (c-testsuite.ts, gcc-torture.ts): compile each program with
// ctk-c (hosted, the C library linked; in this process, so the library is analyzed once) to mid, written as a .mid
// file (apps/c/src/run/midfile.ts; CTK-015 phase 3: there is no Wasm binary), then run every program on the engines asked
// for, each run a child process with a timeout, at most `jobs` at a time:
//
//   interp   mid's interpreter (apps/wasm's): this file run as `corpus.ts --interp PROGRAM.mid ARGV0` (runWasi);
//            it checks the facts ctk-c states, and a program that breaks one (C's undefined behaviour: signed
//            overflow, pointer arithmetic out of its object) stops with mid's UBError: exit 70, "UBError: …" on stderr
//   native   ctk-backend's native backend from mid (assembler text here, cc links it with the runtime), apps/c's native
//            WASI host
//   rv32emu  ctk-backend's RV32 backend on packages/rv32's emulator (apps/c/src/run/rv32emu.ts): this file run as
//            `corpus.ts --rv32emu PROGRAM.mid ARGV0` (C3)
//   v8       the program as a Wasm binary (ctk-c's wasmBinary: mid through ctk-backend's structurizer) on Node's own
//            WebAssembly engine with node:wasi: this file run as `corpus.ts --v8 PROGRAM.mid DIR ARGV0`, DIR a
//            fresh directory. Not one of the gates' engines; it checks the Wasm output (CTK-015 phase 3).
//
// Each run sees an empty file system of its own (CTK-011: the C library's files go through WASI's path_open): an
// in-memory one on interp and rv32emu, a fresh directory, removed afterwards, natively. (CTK-016 removed a fourth
// engine, wazero.) The corpora's default location is $CTK_THIRD_PARTY (THIRD_PARTY below).
//
// Corpus files are untrusted input: they are read as text and compiled; only the modules ctk-c makes from them run,
// and nothing is executed from their directories or written into them. Before each engine's phase the harness waits
// until no timed benchmark runs on the machine (the machine-sharing rule of the ticket).

import { spawn, execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compileProgram, CError, decodeSource, optimizerBisection, wasmBinary } from '../src/index.ts';
import { buildWasiHost, NATIVE_OUT } from '@go-go-golems/ctk-wasm/run/native';
import { hosted } from '../libc/library.ts';
import { runWasi } from '@go-go-golems/ctk-wasm/run/interp';
import { memFS } from '@go-go-golems/ctk-wasm/wasi';
import { runRv32Emu } from '../src/run/rv32emu.ts';
import { readProgram, writeProgram } from '../src/run/midfile.ts';
import { compileMid } from '@go-go-golems/ctk-backend';
import { linkArgs } from '@go-go-golems/ctk-wasm/native';

const here = dirname(fileURLToPath(import.meta.url));
export const ENGINES = ['interp', 'native', 'rv32emu', 'v8'] as const;
/** where the corpora are: $CTK_THIRD_PARTY, or _third_party beside the repository */
export const THIRD_PARTY = process.env['CTK_THIRD_PARTY'] || resolve(here, '../../../..', '_third_party');
export type Engine = (typeof ENGINES)[number];

/** one engine's run of one program */
export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  signal: string | null;
}

export interface Program {
  name: string;
  file: string;
  /** -D definitions for this program (merged over compileAll's) */
  defines?: Record<string, string>;
  /** -fwrapv (GCC's torture tests that ask for it, or for -fno-strict-overflow) */
  wrapv?: boolean;
}

export interface Compiled {
  name: string;
  /** the program in mid (a .mid file) */
  wasm: string | null;
  /** the compile error's first line, when ctk-c rejected the program */
  error: string | null;
}

// ------------------------------------------------------------------ the interpreter's child process
/** the interpreter's exit status for a UBError */
export const UB_EXIT = 70;
if (process.argv[2] === '--interp') {
  const [file, ...args] = process.argv.slice(3);
  try {
    const res = runWasi(readProgram(file), { args, fs: memFS(), write: (fd, b) => writeSync(fd, b) });
    process.exitCode = res.code;
  } catch (e) {
    if ((e as Error).name !== 'UBError') throw e;
    writeSync(2, `UBError: ${(e as Error).message}\n`);
    process.exitCode = UB_EXIT;
  }
}
if (process.argv[2] === '--rv32emu') {
  const [file, ...args] = process.argv.slice(3);
  const res = runRv32Emu(readProgram(file), { args, fs: memFS(), write: (fd, b) => writeSync(fd, b) });
  process.exitCode = res.code;
}

/** Node's WebAssembly (apps/c's type-checking lib has no WebAssembly namespace) */
interface NodeWasm {
  instantiate(bytes: Uint8Array, imports: object): Promise<{ instance: object }>;
  RuntimeError: new () => Error;
}
if (process.argv[2] === '--v8') {
  const [file, dir, ...args] = process.argv.slice(3);
  const WA = (globalThis as unknown as { WebAssembly: NodeWasm }).WebAssembly;
  const { WASI } = await import('node:wasi');
  const wasi = new WASI({ version: 'preview1', args, env: {}, preopens: { '/': dir }, returnOnExit: true });
  try {
    const { instance } = await WA.instantiate(wasmBinary(readProgram(file)), wasi.getImportObject());
    process.exitCode = wasi.start(instance);
  } catch (e) {
    if (!(e instanceof WA.RuntimeError)) throw e;
    writeSync(2, `wasm trap: ${e.message}\n`);
    process.exitCode = 134;
  }
}

// ------------------------------------------------------------------ machine sharing
/** wait until no timed benchmark runs (the ticket's rule: before every heavy run) */
export async function waitForQuietMachine(): Promise<void> {
  // on uu, timed runs have CPUs of their own (CTK-011 19-uu-timed.sh), so corpora need not wait: CTK_NO_TIMING_WAIT=1
  if (process.env['CTK_NO_TIMING_WAIT']) return;
  const marker = join(homedir(), '.cache', 'ctk-timing.active');
  const busy = () => {
    if (existsSync(marker)) return true;
    try {
      execFileSync('pgrep', ['-f', '^(node [^ ]*bench/run\\.ts|[^ ]*/bench-native( |$))'], { stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  };
  let said = false;
  while (busy()) {
    if (!said) console.error('waiting: a timed benchmark is running');
    said = true;
    await new Promise(r => setTimeout(r, 15000));
  }
}

// ------------------------------------------------------------------ compiling
export function compileAll(progs: Program[], work: string, opts: { defines?: Record<string, string>; stackSize?: number; progress?: (n: number) => void } = {}): Compiled[] {
  mkdirSync(work, { recursive: true });
  const { resolve: resolveInc, libc } = hosted();
  return progs.map((p, i) => {
    opts.progress?.(i);
    try {
      const defines = p.defines ? { ...opts.defines, ...p.defines } : opts.defines;
      const r = tk.instrument(optimizerBisection(process.env), () => compileProgram([{ path: p.file, text: decodeSource(readFileSync(p.file)) }], { resolve: resolveInc, libc, defines, stackSize: opts.stackSize, wrapv: p.wrapv }));
      const file = join(work, `${p.name}.mid`);
      writeProgram(file, r.program);
      return { name: p.name, wasm: file, error: null };
    } catch (e) {
      const msg = e instanceof CError ? e.message : `internal: ${(e as Error).stack ?? e}`;
      return { name: p.name, wasm: null, error: msg.split('\n')[0] };
    }
  });
}

// ------------------------------------------------------------------ running
function run(cmd: string, args: string[], timeout: number): Promise<RunResult> {
  return new Promise(res => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let size = 0;
    let timedOut = false;
    const cap = (list: Buffer[]) => (b: Buffer) => {
      size += b.length;
      if (size < 1 << 24) list.push(b);
    };
    child.stdout.on('data', cap(out));
    child.stderr.on('data', cap(err));
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeout);
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      res({ code, signal, timedOut, stdout: Buffer.concat(out).toString('latin1'), stderr: Buffer.concat(err).toString('latin1') });
    });
  });
}

/** `f` with a fresh empty directory under `work`, removed afterwards */
async function inFreshDir<T>(work: string, f: (dir: string) => Promise<T>): Promise<T> {
  mkdirSync(work, { recursive: true });
  const dir = mkdtempSync(join(work, 'root-'));
  try {
    return await f(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const execFileP = (cmd: string, args: string[]) =>
  new Promise<string | null>(res => execFile(cmd, args, (e, _o, stderr) => res(e ? String(stderr || e.message).trim() : null)));

/** `fn` over `items`, `jobs` at a time */
export async function pool<T, R>(items: T[], jobs: number, fn: (t: T, i: number) => Promise<R>, progress?: (done: number) => void): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0,
    done = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
      progress?.(++done);
    }
  };
  await Promise.all(Array.from({ length: Math.min(jobs, items.length) }, worker));
  return results;
}

export interface EngineOptions {
  jobs: number;
  timeout: Record<Engine, number>;
  work: string;
  /** each program's run as it ends (null: it did not compile), with its time: a runner's item line (apps/wasm items.ts) */
  onResult?: (m: Compiled, r: RunResult | null, ms: number) => void;
}

/** run every compiled module on `engine` (programs that did not compile get null) */
export async function runEngine(engine: Engine, mods: Compiled[], argv0: (name: string) => string[], o: EngineOptions): Promise<(RunResult | null)[]> {
  await waitForQuietMachine();
  const t = o.timeout[engine];
  const progress = (n: number) => {
    if (n % 50 === 0 || n === mods.length) process.stderr.write(`  ${engine}: ${n}/${mods.length}\n`);
  };
  const timed = (f: (m: Compiled) => Promise<RunResult | null>) => async (m: Compiled) => {
    const t0 = performance.now();
    const r = await f(m);
    o.onResult?.(m, r, performance.now() - t0);
    return r;
  };
  const self = fileURLToPath(import.meta.url);
  const node = [process.execPath, '--conditions=ctk-source', '--stack-size=4000', '--no-warnings', self] as const;
  if (engine === 'interp' || engine === 'rv32emu')
    return pool(mods, o.jobs, timed(m => (m.wasm ? run(node[0], [...node.slice(1), `--${engine}`, m.wasm, ...argv0(m.name)], t) : Promise.resolve(null))), progress);
  if (engine === 'v8')
    return pool(mods, o.jobs, timed(m => (m.wasm ? inFreshDir(o.work, dir => run(node[0], [...node.slice(1), '--v8', m.wasm!, dir, ...argv0(m.name)], t)) : Promise.resolve(null))), progress);
  // native: assembler text here (one at a time: it is this process's work), links and runs in the pool
  const host = buildWasiHost(NATIVE_OUT);
  return pool(
    mods,
    o.jobs,
    timed(async m => {
      if (!m.wasm) return null;
      const asm = m.wasm.replace(/\.mid$/, '.s');
      const so = m.wasm.replace(/\.mid$/, '.so');
      try {
        { const p = readProgram(m.wasm); writeFileSync(asm, compileMid(p.module, p.ir, {}).asm); }
      } catch (e) {
        return { code: null, signal: null, timedOut: false, stdout: '', stderr: `native compile: ${(e as Error).message.split('\n')[0]}` };
      }
      const err = await execFileP(process.env['CC'] || 'cc', linkArgs(asm, so, NATIVE_OUT));
      if (err) return { code: null, signal: null, timedOut: false, stdout: '', stderr: `native link: ${err.split('\n')[0]}` };
      return inFreshDir(o.work, dir => run(host, ['--dir', dir, so, ...argv0(m.name)], t));
    }),
    progress,
  );
}

// ------------------------------------------------------------------ outcomes
export type Kind = 'pass' | 'compile error' | 'wrong output' | 'wrong exit code' | 'abort' | 'trap' | 'undefined behaviour' | 'timeout' | 'crash' | 'engine error';

export interface Outcome {
  kind: Kind;
  detail: string;
}

/** the common part of judging a run: no module, a timeout, a crash of the host, an engine that could not run it */
export function outcomeOf(m: Compiled, r: RunResult | null): Outcome | null {
  if (m.error !== null) return { kind: 'compile error', detail: m.error };
  if (!r) return { kind: 'engine error', detail: 'not run' };
  if (r.timedOut) return { kind: 'timeout', detail: '' };
  if (r.code === null) return r.signal ? { kind: 'crash', detail: `signal ${r.signal}` } : { kind: 'engine error', detail: r.stderr };
  if (r.code === 134 && /wasm trap/.test(r.stderr)) return { kind: 'trap', detail: r.stderr.split('\n')[0] };
  const ub = r.code === UB_EXIT ? /^UBError: .*$/m.exec(r.stderr) : null;
  if (ub) return { kind: 'undefined behaviour', detail: ub[0] };
  return null;
}

/** an outcome as an item's (apps/wasm items.ts): a pass, a timeout, an engine that could not run it, or a failure */
export function itemOutcome(o: Outcome): 'pass' | 'fail' | 'timeout' | 'error' {
  return o.kind === 'pass' ? 'pass' : o.kind === 'timeout' ? 'timeout' : o.kind === 'engine error' ? 'error' : 'fail';
}

/** counts of outcome kinds */
export function tally(outcomes: Outcome[]): Record<string, number> {
  const t: Record<string, number> = {};
  for (const o of outcomes) t[o.kind] = (t[o.kind] ?? 0) + 1;
  return t;
}

export const repoRoot = resolve(here, '../../..');
