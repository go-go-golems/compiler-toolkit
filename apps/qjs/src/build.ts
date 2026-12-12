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
import type { SpecializeReport } from '@go-go-golems/ctk-mid';
import { opcodeTable, type DumpedFunction } from './bytecode.ts';
import { programC, unsupported } from './images.ts';
import { compileJS, dumpBytecode } from './compile.ts';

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
  const built = compileQuickJS(p, dir, {});
  log(`built QuickJS: ctk-c ${built.ctkcMs} ms, native ${built.nativeMs} ms, ${built.values} mid values, ${statSync(so).size} bytes of shared object`);
  return { so, host, key, built };
}

/** QuickJS compiled by ctk-c and the native backend into `dir`/qjs.so (through a temporary directory renamed into
 * place); with `program`, the program's C (images.ts) is included into quickjs.c's unit instead of the empty table */
function compileQuickJS(
  p: Project,
  dir: string,
  o: { program?: string; specialize?: boolean; onSpecialized?: (r: SpecializeReport) => void },
): { ctkcMs: number; nativeMs: number; values: number; toSpecializedMs?: number } {
  const prog = p.m.programs[0];
  const tmp = `${dir}.${process.pid}.tmp`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  const defines: Record<string, string> = { ...(p.m.defines ?? {}) };
  let sources = prog.sources;
  const include = (p.m.include ?? []).map(i => sourcePath(p, i));
  if (o.program !== undefined) {
    writeFileSync(join(tmp, 'ctk-qjs-program.c'), o.program);
    include.unshift(tmp);
    defines['CTK_QJS_PROGRAM'] = '1';
    sources = sources.filter(s => !s.endsWith('/ctk-qjs-noimages.c'));
  }
  if (o.specialize) defines['CTK_QJS_SPECIALIZE'] = '1';
  const files = sources.map(s => sourcePath(p, s));
  const t0 = performance.now();
  let toSpecializedMs: number | undefined;
  const r = tk.instrument(optimizerBisection(process.env), () =>
    compileProgram(
      files.map(f => ({ path: f, text: decodeSource(readFileSync(f)) })),
      {
        ...hosted(include),
        defines,
        stackSize: prog.stackSize,
        wrapv: (p.m.flags ?? []).includes('-fwrapv'),
        specialize: !!o.specialize,
        onSpecialized: rep => {
          toSpecializedMs = Math.round(performance.now() - t0);
          o.onSpecialized?.(rep);
        },
      },
    ),
  );
  const t1 = performance.now();
  compileNative(r.program, join(tmp, 'qjs.so'));
  const t2 = performance.now();
  const built = { ctkcMs: Math.round(t1 - t0), nativeMs: Math.round(t2 - t1), values: r.program.ir.size, ...(toSpecializedMs !== undefined ? { toSpecializedMs } : {}) };
  writeFileSync(join(tmp, 'build.json'), JSON.stringify({ ...built, warnings: r.warnings.length }, null, 1) + '\n');
  try {
    renameSync(tmp, dir);
  } catch (e) {
    // another process finished the same build first: its result is the same
    rmSync(tmp, { recursive: true, force: true });
    if (!existsSync(join(dir, 'qjs.so'))) throw e;
  }
  return built;
}

/** one function of a built program: whether it got a stub (and why not), whether specializeMid replaced its stub's
 * call (and why not), and the nodes the pass made for it */
export interface FunctionReport {
  id: number;
  name: string;
  /** null: it has a stub; else why not (images.ts's subset) */
  why: string | null;
  specialized?: boolean;
  refused?: string;
  nodes?: number;
  keys?: number;
  materialized?: number;
}

export interface ProgramBuild extends QuickJSBuild {
  functions: FunctionReport[];
  /** milliseconds: ctk-c (to the end of the specializer, and all of it with the optimizer), the native backend */
  times: { toSpecializedMs?: number; ctkcMs: number; nativeMs: number };
  values: number;
}

/**
 * A program built (design-doc/01 §9.2): compiled to bytecode by QuickJS on ctk-c, read back and dumped, an image and a
 * stub per function in the subset (images.ts), the program's bytecode embedded, and QuickJS compiled again with that C
 * in its unit; with `specialize`, CTK_QJS_SPECIALIZE turns the annotations on and specializeMid replaces each stub's
 * call by the interpreter specialized on that image. Cached under `work` by the hash of its inputs.
 */
export function buildProgram(source: string, name: string, opts: { work: string; specialize?: boolean; only?: string[]; log?: (s: string) => void }): ProgramBuild {
  const log = opts.log ?? (() => {});
  const b = buildQuickJS({ log });
  const c = compileJS(b, source, opts.work, name);
  if ('error' in c) throw new Error(`${name}: QuickJS does not compile it: ${c.error}`);
  const fns: DumpedFunction[] = dumpBytecode(b, c.bytecode, opts.work, name);
  const p = quickjsProject();
  const ops = opcodeTable(p.src);
  const functions: FunctionReport[] = fns.map(f => ({ id: f.id, name: f.name, why: opts.only && !opts.only.includes(f.name) ? 'not asked for (--only)' : unsupported(f, ops) }));
  // a stub whose specialized code a later stage of the compiler refuses (CTK-045's pass is new: build diary step 4)
  // loses its stub and the program is built again, so that a build always ends with a correct program
  for (let attempt = 0; ; attempt++) {
    const stubbed = new Set(functions.filter(f => f.why === null).map(f => f.id));
    const program = programC(name, c.bytecode, fns, stubbed);
    const key = createHash('sha256').update(b.key).update('\0').update(program).update(opts.specialize ? 'spec' : 'interp').digest('hex').slice(0, 16);
    const dir = join(opts.work, `${name}-${opts.specialize ? 'spec' : 'interp'}-${key}`);
    const so = join(dir, 'qjs.so');
    const reportFile = join(dir, 'report.json');
    if (existsSync(so) && existsSync(reportFile)) return { ...b, so, ...(JSON.parse(readFileSync(reportFile, 'utf8')) as Pick<ProgramBuild, 'functions' | 'times' | 'values'>) };
    log(`building ${name} (${stubbed.size} of ${fns.length} functions with a stub${opts.specialize ? ', specialized' : ''}) into ${dir}`);
    let built;
    try {
      built = compileQuickJS(p, dir, {
        program,
        specialize: opts.specialize,
        onSpecialized: rep => {
          const byStub = (fnName: string): FunctionReport | undefined => {
            const m = /^qjs_stub_(\d+)$/.exec(fnName);
            return m ? functions.find(f => f.id === Number(m[1])) : undefined;
          };
          for (const f of functions) delete f.specialized, delete f.refused;
          for (const s of rep.specialized) {
            const f = byStub(s.caller.name);
            if (f) Object.assign(f, { specialized: true, nodes: s.nodes.length, keys: s.keys.length, materialized: s.materialized });
          }
          for (const r of rep.refused) {
            const f = byStub(r.caller);
            if (f) Object.assign(f, { specialized: false, refused: r.reason });
          }
        },
      });
    } catch (e) {
      const msg = String((e as Error).message ?? e).split('\n')[0];
      const m = /qjs_stub_(\d+)/.exec(msg);
      const f = m && functions.find(x => x.id === Number(m[1]) && x.why === null);
      if (!f || attempt >= 8) throw e;
      log(`  #${f.id} ${f.name}: its specialized code does not compile (${msg.slice(0, 160)}); built again without its stub`);
      f.why = `its specialized code does not compile: ${msg.slice(0, 200)}`;
      continue;
    }
    const out = { functions, times: { toSpecializedMs: built.toSpecializedMs, ctkcMs: built.ctkcMs, nativeMs: built.nativeMs }, values: built.values };
    writeFileSync(reportFile, JSON.stringify(out, null, 1) + '\n');
    return { ...b, so, ...out };
  }
}
