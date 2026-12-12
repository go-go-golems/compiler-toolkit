// index.ts — apps/qjs's API (CTK-JS-020 design-doc/01 §9.3): QuickJS built by ctk-c (build.ts), run natively (run.ts),
// its own compiler used at build time to make a program's bytecode, the bytecode read back and dumped, and the
// bytecode decoded (bytecode.ts). Phase A of the ticket: the interpreted engine (`interp`); the specialized engine
// (`spec`) needs CTK-045's pass (design-doc/01 §5.7, §11.2).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseDump } from './bytecode.ts';
import type { DumpedFunction } from './bytecode.ts';
import type { QuickJSBuild } from './build.ts';
import { runQjs, uncaught } from './run.ts';

export * from './bytecode.ts';
export * from './build.ts';
export * from './run.ts';

/** the engines of apps/qjs: QuickJS's interpreter as ctk-c compiles it; `spec`, the specialized one, is phase B's */
export const ENGINES = ['interp'] as const;
export type Engine = (typeof ENGINES)[number];

/** QuickJS's own compiler on `source` (a script): its bytecode (JS_WriteObject), or the error it threw. `work` is a
 * directory for the files the native program reads and writes */
export function compileJS(b: QuickJSBuild, source: string, work: string, name = 'prog'): { bytecode: Uint8Array } | { error: string } {
  mkdirSync(work, { recursive: true });
  writeFileSync(join(work, `${name}.js`), source);
  const r = runQjs(b, ['--compile', `${name}.js`, `${name}.bin`], { dir: work });
  if (r.code !== 0) {
    const u = uncaught(r);
    return { error: u ? `${u.name}: ${u.message}` : `exit ${r.code}${r.signal ? ` (${r.signal})` : ''}: ${r.stderr.slice(0, 300)}` };
  }
  return { bytecode: new Uint8Array(readFileSync(join(work, `${name}.bin`))) };
}

/** a program's bytecode read back in a fresh runtime (initialized as a run initializes it), its functions dumped */
export function dumpBytecode(b: QuickJSBuild, bytecode: Uint8Array, work: string, name = 'prog'): DumpedFunction[] {
  mkdirSync(work, { recursive: true });
  writeFileSync(join(work, `${name}.bin`), bytecode);
  const r = runQjs(b, ['--dump', `${name}.bin`], { dir: work });
  if (r.code !== 0) throw new Error(`--dump ${name}.bin: exit ${r.code}: ${r.stderr.slice(0, 300)}`);
  return parseDump(r.stdout);
}
