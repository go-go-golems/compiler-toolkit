// libc-format.ts — how a hosted test program's run is written down in NAME.expected (apps/c/test/libc/), shared by
// the test (libc.test.ts) and the script that writes the expectations from clang + wasi-libc (CTK-018's
// scripts/07-libc-expected-wasi.ts; before it, gcc + glibc, CTK-008's scripts/10): stdout, then `[stderr]` and stderr
// when there is any, then `[exit N]`.

import { existsSync, readFileSync } from 'node:fs';

export function formatRun(stdout: string, stderr: string, code: number): string {
  const nl = (s: string) => (s && !s.endsWith('\n') ? '\n' : '');
  return `${stdout}${nl(stdout)}${stderr ? `[stderr]\n${stderr}${nl(stderr)}` : ''}[exit ${code}]\n`;
}

/** the arguments of NAME.c (NAME.args, one per line), after the program name `prog` */
export function testArgs(file: string): string[] {
  const p = file.replace(/\.c$/, '.args');
  return ['prog', ...(existsSync(p) ? readFileSync(p, 'latin1').replace(/\n$/, '').split('\n') : [])];
}

/** what NAME.c reads from stdin (NAME.stdin), or nothing */
export function testStdin(file: string): Uint8Array {
  const p = file.replace(/\.c$/, '.stdin');
  return existsSync(p) ? new Uint8Array(readFileSync(p)) : new Uint8Array(0);
}
