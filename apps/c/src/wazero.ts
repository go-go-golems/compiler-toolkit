// wazero.ts — the third engine (node): tools/wazero-run, a Go program that runs a WASI command under wazero with
// wazero's own wasi_snapshot_preview1. Built offline from the Go module cache (`npm run build:wazero` in apps/c, or
// buildWazeroRun) into apps/c/out/wazero-run.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hostFlags } from './native.ts';
import type { NativeRun, RunOptions } from './native.ts';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
/** where the runner is built */
export const WAZERO_RUN = join(APP, 'out', 'wazero-run');

/** build the runner (go build, no network: GOPROXY=off, wazero from the module cache); returns its path */
export function buildWazeroRun(out: string = WAZERO_RUN): string {
  execFileSync('go', ['build', '-o', out, '.'], {
    cwd: join(APP, 'tools', 'wazero-run'),
    env: { ...process.env, GOFLAGS: '-mod=mod', GOPROXY: 'off' },
    stdio: 'inherit',
  });
  return out;
}

/** the runner, when it has been built */
export function wazeroRun(): string | null {
  return existsSync(WAZERO_RUN) ? WAZERO_RUN : null;
}

/** run the WASI command in the file `wasm` under wazero: argv is `args` (the program's name first) */
export function runWazero(bin: string, wasm: string, args: string[], opts: RunOptions & { interp?: boolean } = {}): NativeRun {
  const r = spawnSync(bin, [...(opts.interp ? ['-interp'] : []), ...hostFlags(opts, '-'), wasm, ...args], { input: opts.stdin ?? new Uint8Array(0), encoding: 'latin1', timeout: opts.timeout ?? 60000, maxBuffer: 1 << 28 });
  if (r.error && !r.signal) throw r.error;
  return { code: r.status ?? -1, stdout: r.stdout, stderr: r.stderr, signal: r.signal };
}
