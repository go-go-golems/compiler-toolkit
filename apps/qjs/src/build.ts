// build.ts — QuickJS built by ctk-c into a native shared object (CTK-JS-020 design-doc/01 §9.2): the pinned release,
// downloaded, checked and patched by apps/c's fetchProject from quickjs/manifest.json; compiled by ctk-c's
// compileProgram with wasi-libc; compiled to native code by apps/wasm's compileNative; run by apps/wasm's WASI host.
//
// A build takes minutes (ctk-c over QuickJS's 80,000 lines, then the native backend), so it is cached under a key: the
// SHA-256 of everything that decides its output, the C sources it reads (QuickJS's tree, apps/qjs's C, apps/c's WASI
// port) and the compilers' own sources (the toolkit, mid, the backend, ctk-c and its library, apps/wasm). Each build
// goes to a directory of its own and is renamed into place when complete, so processes that build at once (the test
// runner's files, a gate job's workers) never see half a build.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compileProgram, decodeSource, optimizerBisection } from '@go-go-golems/ctk-c';
import { hosted } from '@go-go-golems/ctk-c/libc';
import { loadProject, pathOf } from '@go-go-golems/ctk-c/realworld/manifest';
import type { Project } from '@go-go-golems/ctk-c/realworld/manifest';
import { fetchProject } from '@go-go-golems/ctk-c/realworld/fetch';
import { buildWasiHost, compileNative } from '@go-go-golems/ctk-wasm/run/native';

/** apps/qjs */
export const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
/** where builds are cached unless $CTK_QJS_CACHE says otherwise (git ignores apps/qjs/out) */
export const CACHE = process.env['CTK_QJS_CACHE'] || join(APP, 'out', 'build');

const packageDir = (name: string): string => dirname(fileURLToPath(import.meta.resolve(`${name}/package.json`)));
/** apps/c's directory, through its package (never a relative path: AGENTS.md) */
export const CTKC = packageDir('@go-go-golems/ctk-c');

/** QuickJS's manifest (quickjs/manifest.json) with its places on disk: the patched extraction is p.src */
export function quickjsProject(): Project {
  return loadProject('quickjs', { dir: APP });
}

/** the pinned QuickJS downloaded (unless offline), checked and patched into $CTK_THIRD_PARTY; its source tree */
export function fetchQuickJS(opts: { offline?: boolean; log?: (s: string) => void } = {}): string {
  const p = quickjsProject();
  for (const l of fetchProject(p, { offline: opts.offline }).log) opts.log?.(l);
  return p.src;
}

/** a manifest path on disk: `ctk-c:P` is P in apps/c's package, the rest as apps/c's harness reads them */
export function sourcePath(p: Project, path: string): string {
  return path.startsWith('ctk-c:') ? join(CTKC, path.slice(6)) : pathOf(p, path);
}

/** the files under `dir` whose names end in one of `exts`, sorted (node_modules, out and test directories left out) */
function filesUnder(dir: string, exts: string[]): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    if (!existsSync(d)) return;
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const f = join(d, e.name);
      if (e.isDirectory()) {
        if (!['node_modules', 'out', 'test', 'dist'].includes(e.name)) walk(f);
      } else if (exts.some(x => e.name.endsWith(x))) out.push(f);
    }
  };
  walk(dir);
  return out.sort();
}

/** what a build of QuickJS depends on: the files whose bytes make its key */
function buildInputs(p: Project): string[] {
  const compilers = ['@go-go-golems/compiler-toolkit', '@go-go-golems/ctk-mid', '@go-go-golems/ctk-backend', '@go-go-golems/ctk-wasm'].map(packageDir);
  return [
    ...filesUnder(p.src, ['.c', '.h']),
    ...filesUnder(join(APP, 'c'), ['.c', '.h']),
    ...filesUnder(join(APP, 'quickjs'), ['.c', '.h', '.json', '.patch']),
    ...filesUnder(join(CTKC, 'realworld', 'quickjs'), ['.c', '.h']),
    ...filesUnder(join(CTKC, 'realworld', 'wasi'), ['.c', '.h']),
    ...filesUnder(join(CTKC, 'src'), ['.ts']),
    ...filesUnder(join(CTKC, 'libc'), ['.ts', '.json']),
    ...filesUnder(join(CTKC, 'include'), ['.h']),
    ...compilers.flatMap(d => filesUnder(join(d, 'src'), ['.ts', '.c', '.h'])),
  ];
}

export interface QuickJSBuild {
  /** the shared object */
  so: string;
  /** the WASI host that runs it */
  host: string;
  /** the cache key (the first 16 hex digits of the inputs' SHA-256) */
  key: string;
  /** set when this call built it: milliseconds in ctk-c and in the native backend, mid's size in values */
  built?: { ctkcMs: number; nativeMs: number; values: number };
}

/** QuickJS on ctk-c as a native shared object, from the cache or built now */
export function buildQuickJS(opts: { cache?: string; offline?: boolean; log?: (s: string) => void } = {}): QuickJSBuild {
  const log = opts.log ?? (() => {});
  const p = quickjsProject();
  fetchProject(p, { offline: opts.offline ?? true });
  const h = createHash('sha256');
  for (const f of buildInputs(p)) h.update(f.slice(f.lastIndexOf('/') + 1)).update('\0').update(readFileSync(f)).update('\0');
  const key = h.digest('hex').slice(0, 16);
  const dir = join(opts.cache ?? CACHE, `quickjs-${key}`);
  const so = join(dir, 'qjs.so');
  const host = buildWasiHost();
  if (existsSync(so)) return { so, host, key };

  log(`building QuickJS with ctk-c (key ${key}) into ${dir}`);
  const prog = p.m.programs[0];
  const include = (p.m.include ?? []).map(i => sourcePath(p, i));
  const files = prog.sources.map(s => sourcePath(p, s));
  const t0 = performance.now();
  const r = tk.instrument(optimizerBisection(process.env), () =>
    compileProgram(
      files.map(f => ({ path: f, text: decodeSource(readFileSync(f)) })),
      { ...hosted(include), defines: { ...(p.m.defines ?? {}) }, stackSize: prog.stackSize, wrapv: (p.m.flags ?? []).includes('-fwrapv') },
    ),
  );
  const t1 = performance.now();
  const tmp = `${dir}.${process.pid}.tmp`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  compileNative(r.program, join(tmp, 'qjs.so'));
  const t2 = performance.now();
  const built = { ctkcMs: Math.round(t1 - t0), nativeMs: Math.round(t2 - t1), values: r.program.ir.size };
  writeFileSync(join(tmp, 'build.json'), JSON.stringify({ key, ...built, warnings: r.warnings.length }, null, 1) + '\n');
  try {
    renameSync(tmp, dir);
  } catch (e) {
    // another process finished the same build first: its result is the same
    rmSync(tmp, { recursive: true, force: true });
    if (!existsSync(so)) throw e;
  }
  log(`built QuickJS: ctk-c ${built.ctkcMs} ms, native ${built.nativeMs} ms, ${built.values} mid values, ${statSync(so).size} bytes of shared object`);
  return { so, host, key, built };
}
