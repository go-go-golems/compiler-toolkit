// build.ts — a program of a project built twice:
//   ctk-c      compileProgram in this process, with ctk-c's C library (analyzed once per process), timed, with the
//              lines of the project's files it read (sources and the project's headers; not the C library's);
//   reference  clang --target=wasm32 with ctk-c's own C library compiled by clang (once per work directory), linked
//              by rust-lld into a WASI command: the same library and the same WASI calls, so a difference in output
//              is a difference between the compilers (CTK-008 scripts/14-libc-clang.ts does the same for the tests).
// A failed build is classified (classify.ts). Downloaded sources are read, never run or built by their own scripts.

import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { promisify } from 'node:util';
import { compileProgram, CError, decodeSource, optimizerBisection, writeProgram } from '../src/index.ts';
import { fileResolver, INCLUDE_DIR, LIBC_DIR, LIBC_INCLUDE, libcSources } from '../src/resolve.ts';
import { expandSources, pathOf } from './manifest.ts';
import type { ProgramSpec, Project } from './manifest.ts';
import { classifyCompileError } from './classify.ts';
import type { FailClass } from './classify.ts';

const run = promisify(execFile);

export interface BuildOut {
  ok: boolean;
  /** the program (ctk-c: in mid's text format, midfile.ts; the reference: a Wasm binary), when the build worked */
  wasm?: string;
  /** its size in bytes (ctk-c: the number of values in mid) */
  bytes?: number;
  /** the error (its first lines) and its class, when it did not */
  error?: string;
  class?: FailClass;
  ms: number;
  /** ctk-c: the lines of the project's files it read */
  lines?: number;
}

/** ctk-c's options for a manifest's flags */
export interface FlagOptions {
  wrapv?: boolean;
  wrapvPointer?: boolean;
}

/**
 * the flags a manifest may give (how the project's authors mean its code to be compiled): what ctk-c makes of each, and
 * clang's flags for the reference build. clang 18 has no -fwrapv-pointer (clang 20 adds it), so the reference gets
 * nothing for it: clang does not check the facts, and the reference build is judged by the project's own checks.
 */
const SHARED_FLAGS: Record<string, { ctkc: (o: FlagOptions) => void; clang: string[] }> = {
  '-fwrapv': { ctkc: o => void (o.wrapv = true), clang: ['-fwrapv'] },
  '-fwrapv-pointer': { ctkc: o => void (o.wrapvPointer = true), clang: [] },
};

/** -I directories, -D definitions and the shared flags of a program: its own first (-I) or last (-D, flags), then the
   manifest's */
export function flags(p: Project, prog: ProgramSpec): { include: string[]; defines: Record<string, string>; shared: string[] } {
  const shared = [...(p.m.flags ?? []), ...(prog.flags ?? [])];
  for (const f of shared) if (!Object.hasOwn(SHARED_FLAGS, f)) throw new Error(`${p.m.name}: flag ${f} is not one of ${Object.keys(SHARED_FLAGS).join(', ')}`);
  return {
    include: [...(prog.include ?? []), ...(p.m.include ?? [])].map(i => pathOf(p, i)),
    defines: { ...(p.m.defines ?? {}), ...(prog.defines ?? {}) },
    shared,
  };
}

/** ctk-c's options for the shared flags */
export function sharedOptions(shared: string[]): FlagOptions {
  const o: FlagOptions = {};
  for (const f of shared) SHARED_FLAGS[f].ctkc(o);
  return o;
}

/** clang's flags for the shared flags (the reference build) */
export function clangFlags(shared: string[]): string[] {
  return shared.flatMap(f => SHARED_FLAGS[f].clang);
}

/** build with ctk-c into `out` (a program in mid, midfile.ts) */
export function buildCtkc(p: Project, prog: ProgramSpec, out: string): BuildOut {
  const t0 = performance.now();
  try {
    const files = expandSources(p, prog.sources);
    const { include, defines, shared } = flags(p, prog);
    const r = compileProgram(
      files.map(f => ({ path: f, text: decodeSource(readFileSync(f)) })),
      { resolve: fileResolver(include, { hosted: true }), libc: libcSources(), defines, stackSize: prog.stackSize, ...sharedOptions(shared), ...optimizerBisection(process.env) },
    );
    const ms = performance.now() - t0;
    let lines = 0;
    for (const [path, text] of r.files) if (path.startsWith(p.src + '/') || path.startsWith(p.ours + '/')) lines += text.split('\n').length;
    writeProgram(out, r.program);
    return { ok: true, wasm: out, bytes: r.program.ir.size, ms, lines };
  } catch (e) {
    const ms = performance.now() - t0;
    if (e instanceof CError) return { ok: false, error: e.message.split('\n').slice(0, 3).join('\n'), class: classifyCompileError(e.message), ms };
    return { ok: false, error: `internal: ${String((e as Error).stack ?? e).split('\n').slice(0, 4).join('\n')}`, class: 'compiler crash', ms };
  }
}

const CLANG = () => process.env['CLANG'] ?? 'clang';

/** rust-lld: $RUST_LLD, or the first rustup toolchain that has one (stable first), as apps/wasm's bench finds it */
export function findRustLld(): string {
  const env = process.env['RUST_LLD'];
  if (env) return env;
  const root = join(homedir(), '.rustup', 'toolchains');
  const rel = join('lib', 'rustlib', 'x86_64-unknown-linux-gnu', 'bin', 'rust-lld');
  const chains = existsSync(root) ? readdirSync(root).sort() : [];
  for (const t of [...chains.filter(t => t.startsWith('stable-')), ...chains]) if (existsSync(join(root, t, rel))) return join(root, t, rel);
  throw new Error(`rust-lld not found under ${root}/*/${rel}; set RUST_LLD`);
}
const BASE = ['--target=wasm32', '-mbulk-memory', '-nostdlib', '-nostdinc', '-isystem', LIBC_INCLUDE, '-isystem', INCLUDE_DIR, '-w'];

/** whether clang ($CLANG, default clang) and rust-lld ($RUST_LLD, or rustup's) are there */
export function haveReference(): boolean {
  try {
    findRustLld();
    execFileSync(CLANG(), ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** ctk-c's C library compiled by clang into `dir` (once: kept while no source is newer); the objects */
export async function buildRefLibc(dir: string): Promise<string[]> {
  mkdirSync(dir, { recursive: true });
  const src = join(LIBC_DIR, 'src');
  const objs: string[] = [];
  for (const f of readdirSync(src).filter(f => f.endsWith('.c')).sort()) {
    const obj = join(dir, basename(f, '.c') + '.o');
    const newest = Math.max(statSync(join(src, f)).mtimeMs, ...readdirSync(LIBC_INCLUDE, { recursive: true }).map(h => statSync(join(LIBC_INCLUDE, String(h))).mtimeMs), statSync(join(src, '__libc.h')).mtimeMs);
    // -fno-builtin: clang must not turn the library's own loops into calls of itself
    if (!existsSync(obj) || statSync(obj).mtimeMs < newest) await run(CLANG(), [...BASE, '-O2', '-fno-builtin', '-c', join(src, f), '-o', obj]);
    objs.push(obj);
  }
  return objs;
}

/** build the reference into `out` (a .wasm path), objects in `objDir` */
export async function buildRef(p: Project, prog: ProgramSpec, out: string, objDir: string, libc: string[]): Promise<BuildOut> {
  const t0 = performance.now();
  try {
    mkdirSync(objDir, { recursive: true });
    const files = expandSources(p, prog.sources);
    const { include, defines, shared } = flags(p, prog);
    const cflags = [...BASE, ...(p.m.refFlags ?? ['-O2']), ...(prog.refFlags ?? []), ...clangFlags(shared), ...include.flatMap(i => ['-I', i]), ...Object.entries(defines).map(([k, v]) => `-D${k}=${v}`)];
    const objs: string[] = [];
    for (const [i, f] of files.entries()) {
      const obj = join(objDir, `${i}-${basename(f, '.c')}.o`);
      await run(CLANG(), [...cflags, '-c', f, '-o', obj], { maxBuffer: 1 << 24 });
      objs.push(obj);
    }
    const stack = Math.max(prog.stackSize ?? 0, 1 << 20);
    // the library as an archive (--start-lib): a member is linked only when needed, so a program may define a name the
    // library also defines (Embench's statemate has a variable `time`), as with a static libc
    await run(findRustLld(), ['-flavor', 'wasm', '-z', `stack-size=${stack}`, '-o', out, ...objs, '--start-lib', ...libc, '--end-lib'], { maxBuffer: 1 << 24 });
    return { ok: true, wasm: out, bytes: statSync(out).size, ms: performance.now() - t0 };
  } catch (e) {
    const err = String((e as { stderr?: string }).stderr || (e as Error).message).trim();
    return { ok: false, error: err.split('\n').slice(0, 3).join('\n'), class: 'reference build failed', ms: performance.now() - t0 };
  }
}
