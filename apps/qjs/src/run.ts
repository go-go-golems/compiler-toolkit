// run.ts — running a build of QuickJS (build.ts) natively with ctk-run's WASI host: synchronously (runNative) or as
// a promise (the runners keep several processes going), argv[0] `qjs`, then qjs-main.c's arguments.

import { spawn } from 'node:child_process';
import { hostFlags, runNative } from '@go-go-golems/ctk-run/native';
import { outputText } from '@go-go-golems/ctk-run/wasi';
import type { NativeRun as NativeBytes, RunOptions } from '@go-go-golems/ctk-run/native';
import type { QuickJSBuild } from './build.ts';

export type { RunOptions };
export type NativeRun = Omit<NativeBytes, 'stdout' | 'stderr'> & { stdout: string; stderr: string };

/** run qjs-main with `args` (a script, or a mode and its files: c/qjs-main.c) */
export function runQjs(b: QuickJSBuild, args: string[], opts: RunOptions = {}): NativeRun {
  return outputText(runNative(b.host, b.so, ['qjs', ...args], opts), 'latin1');
}

/** the same, as a promise; a run over its timeout is killed (signal SIGKILL) */
export function runQjsAsync(b: QuickJSBuild, args: string[], opts: RunOptions = {}): Promise<NativeRun> {
  return new Promise((resolve, reject) => {
    const child = spawn(b.host, [...hostFlags(opts, '--'), b.so, 'qjs', ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let killed: string | null = null;
    const timer = setTimeout(() => {
      killed = 'SIGKILL';
      child.kill('SIGKILL');
    }, opts.timeout ?? 60000);
    child.stdout.on('data', (d: Buffer) => out.push(d));
    child.stderr.on('data', (d: Buffer) => err.push(d));
    child.on('error', e => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout: Buffer.concat(out).toString('latin1'), stderr: Buffer.concat(err).toString('latin1'), signal: killed ?? signal });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(opts.stdin ?? new Uint8Array(0));
  });
}

/** the uncaught exception qjs-main reported (`uncaught <name>: …`, its first line of stderr), or null */
export function uncaught(r: NativeRun): { name: string; message: string } | null {
  const m = /^uncaught (\S+): (.*)$/m.exec(r.stderr);
  return m ? { name: m[1], message: m[2] } : null;
}
