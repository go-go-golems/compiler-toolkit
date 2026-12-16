// native/build.ts — the node side of native code: build the runtime library and the spec host with the system C
// compiler, and turn assembler text into a shared object linked against the runtime. The compiler core
// (@go-go-golems/ctk-backend's compileMid) only produces text; this module is what runs `cc`.

import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileMid } from '@go-go-golems/ctk-backend';
import type { CompileOptions, Compiled, NativeTarget } from '@go-go-golems/ctk-backend';
import type { MidProgram } from '@go-go-golems/ctk-mid';

export const NATIVE_SRC = dirname(fileURLToPath(import.meta.url));
const CC = process.env.CC || 'cc';

/** the target this machine runs: AArch64 on arm64 hosts, x86-64 elsewhere (what the system C compiler links) */
export const hostTarget = (): NativeTarget => (process.arch === 'arm64' ? 'a64' : 'x64');

const newer = (out: string, ...ins: string[]) => existsSync(out) && ins.every(i => statSync(i).mtimeMs <= statSync(out).mtimeMs);

/** run `cc` with `-o` a temporary name, then rename it to `out`. node's test runner runs test files in parallel
 *  processes; built in place, one process can execute (or link against) a file another is still writing, which
 *  fails with ETXTBSY. A rename is atomic: the path always names a complete file. */
function ccTo(out: string, args: (o: string) => string[]): void {
  const tmp = `${out}.${process.pid}.tmp`;
  execFileSync(CC, args(tmp), { stdio: 'inherit' });
  renameSync(tmp, out);
}

/** libctkwasm.so in `dir` (rebuilt when runtime.c or runtime.h is newer); returns dir */
export function buildRuntime(dir: string): string {
  mkdirSync(dir, { recursive: true });
  const src = join(NATIVE_SRC, 'runtime.c'),
    hdr = join(NATIVE_SRC, 'runtime.h'),
    out = join(dir, 'libctkwasm.so');
  if (!newer(out, src, hdr)) ccTo(out, o => ['-O2', '-g', '-Wall', '-fPIC', '-shared', '-o', o, src]);
  return dir;
}

/** the spec host in `dir` (with the runtime next to it); returns its path */
export function buildHost(dir: string): string {
  buildRuntime(dir);
  const src = join(NATIVE_SRC, 'host.c'),
    hdr = join(NATIVE_SRC, 'runtime.h'),
    out = join(dir, 'ctkw-host');
  if (!newer(out, src, hdr, join(dir, 'libctkwasm.so')))
    ccTo(out, o => ['-O2', '-g', '-Wall', '-o', o, src, `-L${dir}`, '-lctkwasm', '-ldl', `-Wl,-rpath,${dir}`]);
  return out;
}

/** the arguments that assemble `asm` (a path) and link it with the runtime in `libDir` into the shared object `so` */
export function linkArgs(asm: string, so: string, libDir: string): string[] {
  return ['-shared', '-o', so, asm, `-L${libDir}`, '-lctkwasm', `-Wl,-rpath,${libDir}`, '-Wl,-z,noexecstack'];
}

// Compile and link the caller's private IR. The backend owns this copy.
export function compileToSo(input: Pick<MidProgram, 'module' | 'ir'>, so: string, libDir: string, opts: CompileOptions = {}): Compiled {
  const c = compileMid(input.module, input.ir, { target: hostTarget(), ...opts });
  c.times.cc = assembleSo(c.asm, so, libDir);
  return c;
}

/** With no runtime, a leaf must resolve every symbol within its own image. */
export function assembleSo(source: string, so: string, libDir?: string): number {
  const asm = so.replace(/\.so$/, '') + '.s';
  writeFileSync(asm, source);
  const args = libDir === undefined
    ? ['-shared', '-o', so, asm, '-nostdlib', '-Wl,-z,defs', '-Wl,-z,noexecstack']
    : linkArgs(asm, so, libDir);
  const t0 = performance.now();
  execFileSync(CC, args, { stdio: ['ignore', 'inherit', 'inherit'] });
  return performance.now() - t0;
}

/** Build a trusted Node-API module in the caller's private directory. The
 * caller supplies C sources and link options and owns loading and cleanup. */
export function buildNodeAddon(out: string, args: readonly string[]): string {
  const include = [join(dirname(process.execPath), '../include/node'), '/usr/include/node', '/usr/local/include/node']
    .find(path => existsSync(join(path, 'node_api.h')));
  if (!include) throw new Error('Node addon requires Node headers (node_api.h)');
  ccTo(out, o => ['-O2', '-Wall', '-fPIC', '-shared', '-o', o, '-I', include, ...args]);
  return out;
}

/** run `cc` for many links, `jobs` at a time; resolves to the error text of each (null when it linked) */
export function linkAll(items: { asm: string; so: string }[], libDir: string, jobs: number): Promise<(string | null)[]> {
  const results: (string | null)[] = new Array(items.length).fill(null);
  let next = 0;
  const worker = (): Promise<void> => {
    const i = next++;
    if (i >= items.length) return Promise.resolve();
    return new Promise<void>(res =>
      execFile(CC, linkArgs(items[i].asm, items[i].so, libDir), (err, _out, stderr) => {
        if (err) results[i] = String(stderr || err.message).trim();
        res();
      }),
    ).then(worker);
  };
  return Promise.all(Array.from({ length: Math.max(1, jobs) }, worker)).then(() => results);
}
