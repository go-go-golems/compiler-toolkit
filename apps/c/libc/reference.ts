// libc/reference.ts — the clang side of a like-for-like comparison (CTK-018 design §8.4): the same pinned wasi-libc,
// built by clang with wasi-libc's own CMake build (the static archives and start files of wasm32-wasip1, as wasi-sdk
// builds them), and compiler-rt's builtins for wasm32 (clang's long double there is binary128, done in software;
// musl's strtod and long double printf use it). A program compiled by clang against this sysroot and linked by
// rust-lld is what wasi-sdk would make of it, so a difference from ctk-c's build is a difference between the compilers
// (ctk-c's long double is double: a program that prints a long double's digits differs on purpose).
//
// Built once per pinned source and clang version into $CTK_THIRD_PARTY/ctk-c-libc-ref-<key>/ (sysroot/, builtins/),
// in a directory of its own renamed into place. Needs clang with the wasm32 target, llvm-ar/llvm-nm/llvm-ranlib beside
// it (clang -print-prog-name), CMake 3.26 or newer (wasi-libc's CMakeLists asks for it: $CMAKE, else the PATH's cmake
// when new enough, else $CTK_THIRD_PARTY/cmake-3.28.3, which CTK-018's scripts/09 builds from pinned source on a host
// whose cmake is older, such as uu) and ninja (or make). Nothing of the downloads is run: CMake reads wasi-libc's build
// files and clang compiles C.
//
//   node --conditions=ctk-source libc/reference.ts [--jobs N]     build (once) and print the directory

import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { COMPILER_RT, sourceDir, thirdParty, WASI_LIBC } from './fetch.ts';
import { ARCHIVES, PROGRAM_DEFINES, START } from './library.ts';

const run = promisify(execFile);
const legacySjLj = fileURLToPath(new URL('./reference-sjlj.c', import.meta.url));

/** clang: $CLANG, else clang-18 or clang, whichever runs */
export function clang(): string {
  if (process.env['CLANG']) return process.env['CLANG'];
  for (const c of ['clang-18', 'clang'])
    try {
      execFileSync(c, ['--version'], { stdio: 'ignore' });
      return c;
    } catch {
      /* next */
    }
  throw new Error('no clang (clang-18 or clang; or set CLANG)');
}

/** the version of a cmake, or null when it does not run */
function cmakeVersion(cmd: string): number[] | null {
  try {
    const m = /cmake version (\d+)\.(\d+)/.exec(execFileSync(cmd, ['--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
    return m ? [Number(m[1]), Number(m[2])] : null;
  } catch {
    return null;
  }
}

/** CMake 3.26 or newer: $CMAKE, else cmake on the PATH, else the pinned build in $CTK_THIRD_PARTY (scripts/09) */
export function cmake(): string {
  if (process.env['CMAKE']) return process.env['CMAKE'];
  const ok = (v: number[] | null) => v !== null && (v[0] > 3 || (v[0] === 3 && v[1] >= 26));
  const path = cmakeVersion('cmake');
  if (ok(path)) return 'cmake';
  const pinned = join(thirdParty(), 'cmake-3.28.3', 'bin', 'cmake');
  if (ok(cmakeVersion(pinned))) return pinned;
  throw new Error(
    `wasi-libc's build needs CMake 3.26 or newer; the PATH's is ${path ? path.join('.') : 'missing'}: set CMAKE, or build ${pinned} (CTK-018 scripts/09-cmake-for-the-reference.sh)`,
  );
}

export interface ClangReference {
  dir: string;
  sysroot: string;
  /** the archives' directory (libc.a, crt1-command.o, …) */
  lib: string;
  /** compiler-rt's builtins, one object each (linked as an archive: --start-lib) */
  builtins: string[];
  /**
   * clang's flags for a program's sources: the target, the sysroot, the macros ctk-c's programs get, and
   * `-mllvm -wasm-enable-sjlj`, without which wasi-libc's <setjmp.h> is an #error (its documented way in; a program
   * that only includes it compiles to the same code). Programs that use setjmp link wasi-libc's libsetjmp.
   * Clang 18 uses the table helpers in reference-sjlj.c and emits legacy exception instructions.
   */
  cflags: string[];
  /** rust-lld's arguments after the program's objects: the start file, the library in ctk-c's archive order, builtins */
  linkArgs: string[];
}

/** the sources compiler-rt's CMake builds for wasm32 (GENERIC_TF_SOURCES, GENERIC_SOURCES, as a bare-metal build) */
function builtinSources(crt: string): string[] {
  const cm = readFileSync(join(crt, 'lib/builtins/CMakeLists.txt'), 'utf8');
  const list = (name: string) => {
    const m = new RegExp(`^set\\(${name}\\n([^)]*)\\)`, 'm').exec(cm);
    if (!m) throw new Error(`compiler-rt: no set(${name} …) in lib/builtins/CMakeLists.txt`);
    return m[1].split(/\s+/).filter(f => f.endsWith('.c'));
  };
  return [...list('GENERIC_TF_SOURCES'), ...list('GENERIC_SOURCES')];
}

function key(cc: string): string {
  const h = createHash('sha256');
  h.update(`${WASI_LIBC.name} ${WASI_LIBC.sha256} ${COMPILER_RT.name} ${COMPILER_RT.sha256}\n`);
  h.update(execFileSync(cc, ['--version'], { encoding: 'utf8' }));
  h.update(readFileSync(fileURLToPath(import.meta.url)));
  h.update(readFileSync(legacySjLj));
  return h.digest('hex').slice(0, 20);
}

function describe(dir: string): ClangReference {
  const sysroot = join(dir, 'sysroot');
  const lib = join(sysroot, 'lib', 'wasm32-wasip1');
  const builtins = readdirSync(join(dir, 'builtins'))
    .filter(f => f.endsWith('.o'))
    .sort()
    .map(f => join(dir, 'builtins', f));
  return {
    dir,
    sysroot,
    lib,
    builtins,
    cflags: ['--target=wasm32-wasip1', `--sysroot=${sysroot}`, '-mllvm', '-wasm-enable-sjlj', ...Object.entries(PROGRAM_DEFINES).map(([k, v]) => `-D${k}=${v}`)],
    linkArgs: [join(lib, `${START}.o`), `-L${lib}`, ...ARCHIVES.map(a => `-l${a}`), '-lsetjmp', '--start-lib', ...builtins, '--end-lib'],
  };
}

async function pool<T>(items: T[], jobs: number, f: (x: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(jobs, items.length) }, async () => {
      while (next < items.length) await f(items[next++]);
    }),
  );
}

/** the reference (built on first use); jobs: parallel compiles (default: $CTK_JOBS, else 4) */
export async function clangReference(opts: { jobs?: number; log?: (s: string) => void } = {}): Promise<ClangReference> {
  const cc = clang();
  const dir = join(thirdParty(), `ctk-c-libc-ref-${key(cc)}`);
  if (existsSync(join(dir, 'done'))) return describe(dir);
  const log = opts.log ?? (() => {});
  const jobs = opts.jobs ?? (Number(process.env['CTK_JOBS']) || Math.min(4, cpus().length));
  const tmp = `${dir}.tmp-${process.pid}`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  try {
    // wasi-libc's CMake writes into its source tree: a copy of its own
    const src = join(tmp, 'src'),
      build = join(tmp, 'build');
    cpSync(sourceDir(WASI_LIBC), src, { recursive: true });
    const tool = (t: string) => execFileSync(cc, [`-print-prog-name=${t}`], { encoding: 'utf8' }).trim();
    let ninja = true;
    try {
      execFileSync('ninja', ['--version'], { stdio: 'ignore' });
    } catch {
      ninja = false;
    }
    log(`wasi-libc: cmake (${ninja ? 'ninja' : 'make'}, -j${jobs})`);
    await run(cmake(), ['-S', src, '-B', build, '-G', ninja ? 'Ninja' : 'Unix Makefiles', `-DCMAKE_C_COMPILER=${cc}`, `-DCMAKE_AR=${tool('llvm-ar')}`,
      `-DCMAKE_NM=${tool('llvm-nm')}`, `-DCMAKE_RANLIB=${tool('llvm-ranlib')}`, '-DTARGET_TRIPLE=wasm32-wasip1', '-DBUILD_SHARED=OFF', '-DBINDINGS_TARGET=OFF'], { maxBuffer: 1 << 26 });
    // the static archives and start files only (the shared and component targets download tools: never built)
    const targets = ['sysroot_inc', 'sysroot-c-static', 'sysroot-c-printscan-long-double', 'sysroot-c-printscan-no-floating-point', 'sysroot-wasi-emulated-signal-static',
      'sysroot-wasi-emulated-mman-static', 'sysroot-wasi-emulated-process-clocks-static', 'sysroot-wasi-emulated-getpid-static', 'sysroot-startup-objects', 'sysroot-setjmp-static'];
    await run(ninja ? 'ninja' : 'make', ['-C', build, `-j${jobs}`, ...targets], { maxBuffer: 1 << 28 });
    renameSync(join(build, 'sysroot'), join(tmp, 'sysroot'));
    rmSync(src, { recursive: true, force: true });
    rmSync(build, { recursive: true, force: true });
    // compiler-rt's builtins, flags as its CMake gives them; a source clang refuses for wasm32 is left out (listed)
    const crt = sourceDir(COMPILER_RT);
    const out = join(tmp, 'builtins');
    mkdirSync(out);
    const refused: string[] = [];
    const sources = builtinSources(crt);
    log(`compiler-rt: ${sources.length} builtins`);
    await pool(sources, jobs, async f => {
      try {
        await run(cc, ['--target=wasm32-wasip1', `--sysroot=${join(tmp, 'sysroot')}`, '-O2', '-std=c11', '-fno-builtin', '-ffreestanding', '-fvisibility=hidden', '-w', '-c',
          join(crt, 'lib/builtins', f), '-o', join(out, f.replace(/\.c$/, '.o'))]);
      } catch (e) {
        refused.push(`${f}: ${String((e as { stderr?: string }).stderr ?? e).split('\n')[0]}`);
      }
    });
    await run(cc, ['--target=wasm32-wasip1', `--sysroot=${join(tmp, 'sysroot')}`, '-O2', '-std=c11',
      '-fvisibility=hidden', '-c', legacySjLj, '-o', join(out, 'reference-sjlj.o')]);
    writeFileSync(join(tmp, 'builtins-refused.txt'), refused.sort().join('\n') + '\n');
    writeFileSync(join(tmp, 'done'), `${cc}\n`);
    try {
      renameSync(tmp, dir);
    } catch (e) {
      if (!existsSync(join(dir, 'done'))) throw e; // another process finished first: its copy is the same
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  return describe(dir);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.indexOf('--jobs');
  const r = await clangReference({ jobs: a > 0 ? Number(process.argv[a + 1]) : undefined, log: s => console.error(s) });
  console.error(`builtins: ${r.builtins.length}; refused: ${readFileSync(join(r.dir, 'builtins-refused.txt'), 'utf8').trim() || 'none'}`);
  console.log(r.dir);
}
