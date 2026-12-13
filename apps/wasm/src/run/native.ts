// native.ts — the native engine (node): a WASI command compiled from mid by ctk-backend's native backend (x86-64, or
// AArch64 on an arm64 host) to a shared object, linked with this app's runtime (src/native/runtime.c), and run by the
// native WASI host (src/native/wasi-host.c) in a child process. Builds go to a directory the caller chooses
// (apps/wasm/out/wasi by default, ignored by git); the runtime and the host are rebuilt only when their sources change.
// apps/c (its CLI, tests, corpora and real-world ladder), apps/js (whole programs) and tools/bench use it.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NATIVE_SRC, buildRuntime, compileToSo } from '../native/build.ts';
import type { MidProgram } from '@go-go-golems/ctk-mid';
import type { Compiled } from '@go-go-golems/ctk-backend';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** the native WASI host's source */
export const WASI_HOST_SRC = join(NATIVE_SRC, 'wasi-host.c');
/** where builds go unless the caller says otherwise */
export const NATIVE_OUT = join(APP, 'out', 'wasi');
const CC = process.env['CC'] || 'cc';

const newer = (out: string, ...ins: string[]) => existsSync(out) && ins.every(i => statSync(i).mtimeMs <= statSync(out).mtimeMs);

/** the runtime (libctkwasm.so) and the WASI host (ctkc-wasi) in `dir`; returns the host's path */
export function buildWasiHost(dir: string = NATIVE_OUT): string {
  mkdirSync(dir, { recursive: true });
  buildRuntime(dir);
  const out = join(dir, 'ctkc-wasi');
  const hdr = join(NATIVE_SRC, 'runtime.h');
  if (!newer(out, WASI_HOST_SRC, hdr, join(dir, 'libctkwasm.so'))) {
    // a temporary name, then a rename: test files run in parallel processes (see native/build.ts)
    const tmp = `${out}.${process.pid}.tmp`;
    execFileSync(CC, ['-O2', '-g', '-Wall', `-I${NATIVE_SRC}`, '-o', tmp, WASI_HOST_SRC, `-L${dir}`, '-lctkwasm', '-ldl', `-Wl,-rpath,${dir}`], { stdio: 'inherit' });
    renameSync(tmp, out);
  }
  return out;
}

/** compile a program (or a Wasm binary: the real-world ladder's reference builds) to the shared object `so` (with its
   assembler text next to it), linked with the runtime in `dir`. A binary is compiled for imports that cannot throw
   (apps/wasm's `importsThrow: false`): the WASI host links only its own C functions, which cannot */
export function compileNative(prog: MidProgram | Uint8Array, so: string, dir: string = NATIVE_OUT): Compiled {
  // the backend optimizes the module in place: it gets a copy, the program stays as it is
  return compileToSo(prog instanceof Uint8Array ? prog : { module: prog.module, ir: prog.ir.clone() }, so, dir, { importsThrow: false });
}

export interface NativeRun {
  code: number;
  /** stdout and stderr, bytes as Latin-1 characters */
  stdout: string;
  stderr: string;
  /** set when the host did not exit normally (killed by a signal, or by the timeout) */
  signal: string | null;
}

/** how a command runs: its stdin, a time limit in ms, a directory it sees as its "/" (none by default), its environment */
export interface RunOptions {
  stdin?: Uint8Array;
  timeout?: number;
  dir?: string;
  env?: string[];
}

/** the host's options before the module: --dir DIR and --env NAME=VALUE… */
export function hostFlags(opts: RunOptions, dash: '--' | '-'): string[] {
  return [...(opts.dir ? [`${dash}dir`, opts.dir] : []), ...(opts.env ?? []).flatMap(e => [`${dash}env`, e])];
}

/** run a compiled command with the host: argv is `args` (the program's name first), stdin the given bytes */
export function runNative(host: string, so: string, args: string[], opts: RunOptions = {}): NativeRun {
  const r = spawnSync(host, [...hostFlags(opts, '--'), so, ...args], { input: opts.stdin ?? new Uint8Array(0), encoding: 'latin1', timeout: opts.timeout ?? 60000, maxBuffer: 1 << 28 });
  if (r.error && !r.signal) throw r.error;
  return { code: r.status ?? -1, stdout: r.stdout, stderr: r.stderr, signal: r.signal };
}
