// engines.ts — running a whole program (whole/link.ts) as a WASI command on each engine (CTK-JS-003 design-doc/01 §5.8): mid's
// interpreter (ctk-run's runWasi), WebAssembly (node's, with ctk-run's WASI host), and native code
// (ctk-run's native WASI host, ctkc-wasi, with the module compiled to a shared object by the native backend: x86-64,
// or AArch64 on an arm64 host). Every engine gives the program's standard output and error, decoded as UTF-8.

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { optimizeMid } from '@go-go-golems/ctk-mid';
import type { MidProgram, MidStrategy } from '@go-go-golems/ctk-mid';
import { runWasi } from '@go-go-golems/ctk-run/interp';
import { buildWasiHost, compileNative, runNative } from '@go-go-golems/ctk-run/native';
import { TRAP_EXIT, outputText } from '@go-go-golems/ctk-run/wasi';
import { runWebAssembly } from '@go-go-golems/ctk-run/web';
import { NATIVE_DIR } from '@go-go-golems/ctk-run/instance';
import type { WholeProgram } from './whole/program.ts';

export type WholeEngine = 'mid' | 'wasm' | 'native';
export const WHOLE_ENGINES: readonly WholeEngine[] = ['mid', 'wasm', 'native'];

export interface WholeRun {
  /** the exit status: 0, or TRAP_EXIT (134) when the program trapped (an abort: its reason is on stderr) */
  code: number;
  stdout: string;
  stderr: string;
}

/** JS owns Mid optimization. Retain only the program needed by the backends.
 * Treat a completed frontend result as immutable. Each backend clones before
 * transforming it and an interpreted instance keeps its own runtime state. */
const optimized = new WeakMap<MidProgram, MidProgram>();
export function prepareWhole(p: MidProgram, strategy: MidStrategy = 'standard'): MidProgram {
  if (strategy === 'baseline') return p;
  // A custom strategy can be edited between runs and contain observers. Only the standard result is reusable.
  let program = strategy === 'standard' ? optimized.get(p) : undefined;
  if (!program) {
    const ir = p.ir.clone();
    optimizeMid(ir, {}, strategy);
    program = { ir, module: p.module, features: p.features };
    if (strategy === 'standard') optimized.set(p, program);
  }
  return program;
}

/** Run a whole program on an engine. `optimize` (default true) runs mid's optimizer first, once per program whatever
 * the engines: mid, Wasm and native take the same optimized functions (the native backend's own passes follow).
 * `timeout` limits the native program's run, in ms (runNative's 60 s by default): a program it stops exits as a trap
 * would, with a line on standard error that says so. */
export function runWhole(p: WholeProgram, engine: WholeEngine, opts: { optimize?: boolean; midStrategy?: MidStrategy; timeout?: number } = {}): WholeRun {
  const program = prepareWhole(p, opts.optimize === false ? 'baseline' : opts.midStrategy);
  if (engine === 'mid') {
    const r = runWasi(program);
    return outputText(r, 'utf8');
  }
  if (engine === 'wasm') return outputText(runWebAssembly(wasmBinary(program)), 'utf8');
  mkdirSync(NATIVE_DIR, { recursive: true });
  const host = buildWasiHost(NATIVE_DIR);
  const work = mkdtempSync(join(tmpdir(), 'ctk-js-whole-'));
  try {
    const so = join(work, 'program.so');
    compileNative(program, so, NATIVE_DIR);
    const r = runNative(host, so, ['program'], { timeout: opts.timeout });
    const { stdout, stderr } = outputText(r, 'utf8');
    const killed = r.signal ? `native: stopped by ${r.signal}${r.signal === 'SIGTERM' ? ' (the time limit)' : ''}\n` : '';
    return { code: r.signal ? TRAP_EXIT : r.code, stdout, stderr: stderr + killed };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
