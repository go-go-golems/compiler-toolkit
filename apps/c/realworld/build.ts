// build.ts — a program of a project built twice:
//   ctk-c      compileProgram in this process, with wasi-libc (libc/library.ts: its members analyzed once per
//              process), timed, with the lines of the project's files it read (sources and the project's headers; not
//              the C library's);
//   reference  clang --target=wasm32-wasip1 against the same pinned wasi-libc built by clang, with compiler-rt's
//              builtins (libc/reference.ts, built once per host), linked by rust-lld into a WASI command: the same
//              library and the same WASI calls, so a difference in output is a difference between the compilers
//              (CTK-018 design §8.4; clang's long double is binary128 and ctk-c's double, the one difference on purpose).
// A failed build is classified (classify.ts). Downloaded sources are read, never run or built by their own scripts.

import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { promisify } from 'node:util';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compileProgram, CError, decodeSource, optimizerBisection } from '../src/index.ts';
import { writeProgram } from '../src/run/midfile.ts';
import { hosted } from '../libc/library.ts';
import { clang, clangReference } from '../libc/reference.ts';
import type { ClangReference } from '../libc/reference.ts';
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
  gcRoots?: boolean | string[];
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

/**
 * -fgc-roots[=F,G] for MicroPython's conservative GC. The reference inserts the same root stores after translating
 * clang's Wasm to mid, where the values that clang kept in Wasm locals are visible.
 */
const gcRootsFlag = (f: string): { ctkc: (o: FlagOptions) => void; clang: string[] } | null =>
  f === '-fgc-roots' ? { ctkc: o => void (o.gcRoots = true), clang: [] } : f.startsWith('-fgc-roots=') ? { ctkc: o => void (o.gcRoots = f.slice(11).split(',').filter(Boolean)), clang: [] } : null;
const sharedFlag = (f: string) => (Object.hasOwn(SHARED_FLAGS, f) ? SHARED_FLAGS[f] : gcRootsFlag(f));

/** -I directories, -D definitions and the shared flags of a program: its own first (-I) or last (-D, flags), then the
   manifest's */
export function flags(p: Project, prog: ProgramSpec): { include: string[]; defines: Record<string, string>; shared: string[] } {
  const shared = [...(p.m.flags ?? []), ...(prog.flags ?? [])];
  for (const f of shared) if (!sharedFlag(f)) throw new Error(`${p.m.name}: flag ${f} is not one of ${Object.keys(SHARED_FLAGS).join(', ')}, -fgc-roots[=F,G]`);
  return {
    include: [...(prog.include ?? []), ...(p.m.include ?? [])].map(i => pathOf(p, i)),
    defines: { ...(p.m.defines ?? {}), ...(prog.defines ?? {}) },
    shared,
  };
}

/** ctk-c's options for the shared flags */
export function sharedOptions(shared: string[]): FlagOptions {
  const o: FlagOptions = {};
  for (const f of shared) sharedFlag(f)!.ctkc(o);
  return o;
}

/** clang's flags for the shared flags (the reference build) */
export function clangFlags(shared: string[]): string[] {
  return shared.flatMap(f => sharedFlag(f)!.clang);
}

/** build with ctk-c into `out` (a program in mid, midfile.ts) */
export function buildCtkc(p: Project, prog: ProgramSpec, out: string): BuildOut {
  const t0 = performance.now();
  try {
    const files = expandSources(p, prog.sources);
    const { include, defines, shared } = flags(p, prog);
    const r = tk.instrument(optimizerBisection(process.env), () =>
      compileProgram(
        files.map(f => ({ path: f, text: decodeSource(readFileSync(f)) })),
        { ...hosted(include), defines, stackSize: prog.stackSize, ...sharedOptions(shared) },
      ),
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
/** whether clang ($CLANG, else clang-18 or clang), cmake and rust-lld ($RUST_LLD, or rustup's) are there */
export function haveReference(): boolean {
  try {
    findRustLld();
    clang();
    execFileSync('cmake', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** the reference's library: wasi-libc by clang and compiler-rt's builtins (libc/reference.ts; built once per host) */
export async function buildRefLibc(): Promise<ClangReference> {
  return clangReference();
}

/** build the reference into `out` (a .wasm path), objects in `objDir`, compiling `jobs` files at a time */
export async function buildRef(p: Project, prog: ProgramSpec, out: string, objDir: string, libc: ClangReference, jobs = 1): Promise<BuildOut> {
  const t0 = performance.now();
  try {
    mkdirSync(objDir, { recursive: true });
    const files = expandSources(p, prog.sources);
    const { include, defines, shared } = flags(p, prog);
    const cflags = [...libc.cflags, '-mbulk-memory', '-w', ...(p.m.refFlags ?? ['-O2']), ...(prog.refFlags ?? []), ...clangFlags(shared), ...include.flatMap(i => ['-I', i]), ...Object.entries(defines).map(([k, v]) => `-D${k}=${v}`)];
    const objs = files.map((f, i) => join(objDir, `${i}-${basename(f, '.c')}.o`));
    let next = 0;
    const worker = async () => {
      while (next < files.length) {
        const i = next++;
        await run(clang(), [...cflags, '-c', files[i], '-o', objs[i]], { maxBuffer: 1 << 24 });
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(jobs, files.length)) }, worker));
    const stack = Math.max(prog.stackSize ?? 0, 1 << 20);
    // the library's archives: a member is linked only when needed, so a program may define a name the library also
    // defines (Embench's statemate has a variable `time`), as with a static libc
    const linkFlags = sharedOptions(shared).gcRoots ? ['--export=__stack_pointer'] : [];
    await run(findRustLld(), ['-flavor', 'wasm', '-z', `stack-size=${stack}`, ...linkFlags, '-o', out, ...objs, ...libc.linkArgs], { maxBuffer: 1 << 24 });
    return { ok: true, wasm: out, bytes: statSync(out).size, ms: performance.now() - t0 };
  } catch (e) {
    const err = String((e as { stderr?: string }).stderr || (e as Error).message).trim();
    return { ok: false, error: err.split('\n').slice(0, 3).join('\n'), class: 'reference build failed', ms: performance.now() - t0 };
  }
}
