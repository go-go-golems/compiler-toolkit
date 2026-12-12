// compile.ts — QuickJS's own compiler at build time, run natively on QuickJS built by ctk-c: a script's bytecode
// (JS_WriteObject), and that bytecode read back in a fresh runtime initialized as a run initializes it, its functions
// dumped (c/ctk-qjs-dump.c): the relocated bytes and headers the images are made of (design-doc/01 §2.8, §6.1).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseDump } from './bytecode.ts';
import type { DumpedFunction } from './bytecode.ts';
import type { QuickJSBuild } from './build.ts';
import { runQjs, uncaught } from './run.ts';

/** QuickJS's own compiler on `source` (a script): its bytecode, or the error it threw. `work` is a directory for the
 * files the native program reads and writes */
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
