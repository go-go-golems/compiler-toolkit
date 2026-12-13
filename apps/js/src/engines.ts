// engines.ts — running a whole program (whole/link.ts) as a WASI command on each engine (CTK-JS-003 design-doc/01 §5.8): mid's
// interpreter (apps/wasm's runWasi), WebAssembly (node's, with apps/wasm's WASI host), and native code
// (apps/wasm's native WASI host, ctkc-wasi, with the module compiled to a shared object by the native backend: x86-64,
// or AArch64 on an arm64 host). Every engine gives the program's standard output and error, decoded as UTF-8.

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm';
import { optimizeMid } from '@go-go-golems/ctk-mid';
import type { FunctionStats } from '@go-go-golems/ctk-backend';
import { runWasi } from '@go-go-golems/ctk-wasm/run/interp';
import { buildWasiHost, compileNative, runNative } from '@go-go-golems/ctk-wasm/run/native';
import { TRAP_EXIT, WasiExit, jsImports, wasiHost } from '@go-go-golems/ctk-wasm/wasi';
import { NATIVE_DIR } from './native.ts';
import type { WholeProgram } from './whole/program.ts';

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

/** what a build takes of a whole program: its functions and the Wasm module around them. A caller that keeps only
 * these lets the rest of compileWhole's result go before the backend runs (tools/bench-js: the ign module, the TJS IR
 * and the image are hundreds of MB for a real program) */
export type BuildInput = Pick<WholeProgram, 'ir' | 'module' | 'features'>;

/** each program's functions after mid's optimizer, made once for all the engines it runs on (CTK-JS-014: the
 * optimizer was the largest part of a whole-program test, and ran once per engine), and the optimizer's time (ms) */
const OPTIMIZED = new WeakMap<BuildInput, { ir: WholeProgram['ir']; ms: number }>();
function optimizedOnce(p: BuildInput): { ir: WholeProgram['ir']; ms: number } {
  let o = OPTIMIZED.get(p);
  if (!o) {
    const t0 = performance.now();
    const ir = p.ir.clone();
    optimizeMid(ir);
    o = { ir, ms: performance.now() - t0 };
    OPTIMIZED.set(p, o);
  }
  return o;
}
/** the program's functions an engine takes (in place: a copy), after mid's optimizer unless `optimize` is false */
const irFor = (p: BuildInput, optimize: boolean): WholeProgram['ir'] => (optimize ? optimizedOnce(p).ir : p.ir).clone();

/** what a build took, in ms per stage: `optimizeMid` (the program's one run of mid's optimizer, whichever build made
 * it), then the backend's stages (the native backend's legalize … select, allocate, emit, and `cc`; the Wasm
 * emitter's `emit`) */
export type BuildTimes = Record<string, number>;

/**
 * A whole program's native code (CTK-JS-016, its design's Q2): mid's optimizer (once per program, unless `optimize`
 * is false), then the native backend (this machine's target) and cc, into the shared object `so`. runWhole's native
 * engine and tools/bench-js's native builds are this one build. `dir` holds the runtime it links with.
 */
export function buildNative(p: BuildInput, so: string, opts: { optimize?: boolean; dir?: string } = {}): { times: BuildTimes; stats: FunctionStats[] } {
  const optimize = opts.optimize !== false;
  const o = optimize ? optimizedOnce(p) : null;
  // compileNative copies the functions it is given
  const c = compileNative({ module: p.module, ir: o ? o.ir : p.ir, features: p.features }, so, opts.dir ?? NATIVE_DIR);
  return { times: { ...(o ? { optimizeMid: o.ms } : {}), ...c.times }, stats: c.stats };
}

/** A whole program as a Wasm module (its bytes), after mid's optimizer as buildNative's; runWhole's Wasm engine and
 * tools/bench-js's Wasm builds */
export function buildWasm(p: BuildInput, opts: { optimize?: boolean } = {}): { bytes: Uint8Array; times: BuildTimes } {
  const optimize = opts.optimize !== false;
  const o = optimize ? optimizedOnce(p) : null;
  const t0 = performance.now();
  const bytes = encode(emitModule(p.module, (o ? o.ir : p.ir).clone()).module);
  return { bytes, times: { ...(o ? { optimizeMid: o.ms } : {}), emit: performance.now() - t0 } };
}

/** Run a whole program on an engine. `optimize` (default true) runs mid's optimizer first, once per program whatever
 * the engines: mid, Wasm and native take the same optimized functions (the native backend's own passes follow).
 * `timeout` limits the native program's run, in ms (runNative's 60 s by default): a program it stops exits as a trap
 * would, with a line on standard error that says so. */
export function runWhole(p: WholeProgram, engine: WholeEngine, opts: { optimize?: boolean; timeout?: number } = {}): WholeRun {
  const optimize = opts.optimize !== false;
  if (engine === 'mid') {
    const r = runWasi({ module: p.module, ir: irFor(p, optimize), features: p.features });
    return { code: r.code, stdout: utf8(r.stdout), stderr: utf8(r.stderr) };
  }
  if (engine === 'wasm') {
    let stdout = '';
    let stderr = '';
    const bytes: number[][] = [[], []];
    const host = wasiHost({ write: (fd, b) => void bytes[fd === 1 ? 0 : 1].push(...b) });
    const W = (globalThis as unknown as { WebAssembly: Wasm }).WebAssembly;
    const inst = new W.Instance(new W.Module(buildWasm(p, { optimize }).bytes), { wasi_snapshot_preview1: jsImports(host) });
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
    buildNative(p, so, { optimize });
    const r = runNative(host, so, ['program'], { timeout: opts.timeout });
    const killed = r.signal ? `native: stopped by ${r.signal}${r.signal === 'SIGTERM' ? ' (the time limit)' : ''}\n` : '';
    return { code: r.signal ? TRAP_EXIT : r.code, stdout: utf8(r.stdout), stderr: utf8(r.stderr) + killed };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
