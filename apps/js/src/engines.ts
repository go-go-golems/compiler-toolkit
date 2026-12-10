// engines.ts — running a whole program (whole.ts) as a WASI command on each engine (CTK-JS-003 design-doc/01 §5.8): mid's
// interpreter (apps/wasm's runWasi), WebAssembly (node's, with apps/wasm's WASI host), and native code
// (apps/wasm's native WASI host, ctkc-wasi, with the module compiled to a shared object by the native backend: x86-64,
// or AArch64 on an arm64 host). Every engine gives the program's standard output and error, decoded as UTF-8.

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm';
import { WASM3, optimizeMid } from '@go-go-golems/ctk-mid';
import { runWasi } from '@go-go-golems/ctk-wasm/run/interp';
import { buildWasiHost, compileNative, runNative } from '@go-go-golems/ctk-wasm/run/native';
import { TRAP_EXIT, WasiExit, jsImports, wasiHost } from '@go-go-golems/ctk-wasm/wasi';
import { NATIVE_DIR } from './native.ts';
import type { WholeProgram } from './whole.ts';

export type WholeEngine = 'mid' | 'wasm' | 'native';
export const WHOLE_ENGINES: readonly WholeEngine[] = ['mid', 'wasm', 'native'];

export interface WholeRun {
  /** the exit status: 0, or TRAP_EXIT (134) when the program trapped (an abort: its reason is on stderr) */
  code: number;
  stdout: string;
  stderr: string;
}

/** node's WebAssembly (the app's sources type-check without the DOM's types) */
interface Wasm {
  Module: new (bytes: Uint8Array) => object;
  Instance: new (module: object, imports: object) => { exports: Record<string, unknown> };
  RuntimeError: new () => Error;
}

const utf8 = (latin1: string): string => new TextDecoder().decode(Uint8Array.from(latin1, c => c.charCodeAt(0)));

/** each program's functions after mid's optimizer, made once for all the engines it runs on (CTK-JS-014: the
 * optimizer was the largest part of a whole-program test, and ran once per engine) */
const OPTIMIZED = new WeakMap<WholeProgram, WholeProgram['ir']>();
function optimizedOnce(p: WholeProgram): WholeProgram['ir'] {
  let ir = OPTIMIZED.get(p);
  if (!ir) {
    ir = p.ir.clone();
    optimizeMid(ir);
    OPTIMIZED.set(p, ir);
  }
  return ir;
}
/** the program's functions an engine takes (in place: a copy), after mid's optimizer unless `optimize` is false */
const irFor = (p: WholeProgram, optimize: boolean): WholeProgram['ir'] => (optimize ? optimizedOnce(p) : p.ir).clone();

/** Run a whole program on an engine. `optimize` (default true) runs mid's optimizer first, once per program whatever
 * the engines: mid, Wasm and native take the same optimized functions (the native backend's own passes follow).
 * `timeout` limits the native program's run, in ms (runNative's 60 s by default): a program it stops exits as a trap
 * would, with a line on standard error that says so. */
export function runWhole(p: WholeProgram, engine: WholeEngine, opts: { optimize?: boolean; timeout?: number } = {}): WholeRun {
  const optimize = opts.optimize !== false;
  if (engine === 'mid') {
    const r = runWasi({ module: p.shell, ir: irFor(p, optimize), features: WASM3 });
    return { code: r.code, stdout: utf8(r.stdout), stderr: utf8(r.stderr) };
  }
  if (engine === 'wasm') {
    let stdout = '';
    let stderr = '';
    const bytes: number[][] = [[], []];
    const host = wasiHost({ write: (fd, b) => void bytes[fd === 1 ? 0 : 1].push(...b) });
    const { module } = emitModule(p.shell, irFor(p, optimize));
    const W = (globalThis as unknown as { WebAssembly: Wasm }).WebAssembly;
    const inst = new W.Instance(new W.Module(encode(module)), { wasi_snapshot_preview1: jsImports(host) });
    const memory = inst.exports.memory as { buffer: ArrayBuffer };
    host.bindBytes(() => new Uint8Array(memory.buffer));
    let code = 0;
    try {
      (inst.exports._start as () => void)();
    } catch (e) {
      if (e instanceof WasiExit) code = e.code;
      else if (e instanceof W.RuntimeError) {
        code = TRAP_EXIT;
        stderr = `wasm trap: ${(e as Error).message}\n`;
      } else throw e;
    }
    stdout = new TextDecoder().decode(Uint8Array.from(bytes[0]));
    stderr = new TextDecoder().decode(Uint8Array.from(bytes[1])) + stderr;
    return { code, stdout, stderr };
  }
  mkdirSync(NATIVE_DIR, { recursive: true });
  const host = buildWasiHost(NATIVE_DIR);
  const work = mkdtempSync(join(tmpdir(), 'ctk-js-whole-'));
  try {
    const so = join(work, 'program.so');
    // compileNative copies the functions it is given
    compileNative({ module: p.shell, ir: optimize ? optimizedOnce(p) : p.ir, features: WASM3 }, so, NATIVE_DIR);
    const r = runNative(host, so, ['program'], { timeout: opts.timeout });
    const killed = r.signal ? `native: stopped by ${r.signal}${r.signal === 'SIGTERM' ? ' (the time limit)' : ''}\n` : '';
    return { code: r.signal ? TRAP_EXIT : r.code, stdout: utf8(r.stdout), stderr: utf8(r.stderr) + killed };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
