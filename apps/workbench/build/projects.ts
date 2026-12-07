// build/projects.ts — the built-in projects and their files, gathered at build time:
//   - the examples (projects/examples/*.c), one project each, files inline in the page;
//   - SQLite 3.54.1 (public domain): the amalgamation, the shell, speedtest1 and our files (the console, the VFS of
//     apps/c/realworld/sqlite), from the pinned extraction in $CTK_THIRD_PARTY; two projects over one blob;
//   - Doom: doomgeneric e257a09 (GPL-2.0, its source shipped in the page with its licence) and our playable platform
//     layer (apps/c/realworld/doom/doomgeneric_ctk.c), compiled as apps/c/realworld/doom/build.ts does. Freedoom's WAD
//     (BSD) is not in the page (in workbench-full.html only): the page loads it from beside itself or from a drop.
// Third-party files are read from the cache, never from the repository, and fetched there (sha256-checked) if missing.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeSource } from '@go-go-golems/ctk-c';
import { expandSources, loadProject, programs, REALWORLD } from '@go-go-golems/ctk-c/realworld/manifest';
import type { Project } from '@go-go-golems/ctk-c/realworld/manifest';
import { fetchProject } from '@go-go-golems/ctk-c/realworld/fetch';
import type { ProjectSpec } from '@go-go-golems/ctk-workbench';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const PROJECTS = join(APP, 'projects');

/** a built-in project as the build gathers it: the files go into the blob `blob` (shared by projects that name it) */
export interface GatheredProject {
  spec: ProjectSpec;
  blob: string;
  files: Record<string, string>;
}

const text = (p: string): string => decodeSource(readFileSync(p));

function spec(s: Partial<ProjectSpec> & Pick<ProjectSpec, 'id' | 'title' | 'about' | 'group'>): ProjectSpec {
  return {
    licence: '',
    layout: 'workbench',
    focus: {},
    ...s,
    compile: { sources: [], include: [], defines: {}, target: 'wasm', optimize: true, trace: ['*'], options: {}, ...s.compile },
    run: { kind: 'wasi', args: [], stdin: '', files: {}, external: {}, ...s.run },
  };
}

const ABOUT: Record<string, { title: string; about: string; trace: string[]; run?: Partial<ProjectSpec['run']>; hosted?: boolean; fn?: string }> = {
  'hello.c': { title: 'Hello', about: 'printf from wasi-libc: the C library linked as a static archive', trace: ['main', '_start'], run: { args: ['one', 'two'] }, fn: 'main' },
  'loops.c': { title: 'Loops', about: 'inline, gvn, licm and strength reduction on loops; unrolled and vectorized by the backends', trace: ['sum_squares', 'scale', 'dot', 'main'], fn: 'sum_squares' },
  'fib.c': { title: 'Recursion', about: 'fib stays recursive; tail recursion (gcd) becomes a loop', trace: ['fib', 'gcd', 'main'], run: { args: ['25'] }, fn: 'gcd' },
  'sort.c': { title: 'Sorting', about: 'qsort through a function pointer, malloc, strings', trace: ['by_length', 'main'], fn: 'by_length' },
  'mandel.c': { title: 'Mandelbrot', about: 'floating point: the Mandelbrot set as text', trace: ['escape', 'main'], fn: 'escape' },
  'freestanding.c': { title: 'Freestanding', about: 'no C library (-nostdlib): small exported functions, the smallest IR to read', trace: ['*'], run: { kind: 'exports', args: ['add 2 3', 'clamp 12 0 10', 'popcount 255', 'sum_to 100'] }, hosted: false, fn: 'popcount' },
};

/** the examples (no third-party files: the tests use them alone) */
export function gatherExamples(): GatheredProject[] {
  const dir = join(PROJECTS, 'examples');
  return Object.entries(ABOUT).map(([file, a]) => ({
    blob: '',
    files: { [file]: text(join(dir, file)) },
    spec: spec({
      id: basename(file, '.c'),
      title: a.title,
      about: a.about,
      group: 'Examples',
      licence: 'MIT (ours)',
      layout: 'workbench',
      focus: { file, fn: a.fn },
      compile: { sources: [file], include: [], defines: {}, target: 'wasm', optimize: true, trace: a.trace, options: { hosted: a.hosted ?? true } },
      run: { kind: 'wasi', args: [], stdin: '', files: {}, external: {}, ...a.run },
    }),
  }));
}

function fetched(name: string, log: (s: string) => void): Project {
  const p = loadProject(name);
  for (const l of fetchProject(p, { offline: false }).log) log(`${name}: ${l}`);
  return p;
}

function sqlite(log: (s: string) => void): GatheredProject[] {
  const p = fetched('sqlite', log);
  const amal = join(p.extract, '0', 'sqlite-amalgamation-3540100');
  const ours = join(REALWORLD, 'sqlite');
  const files: Record<string, string> = {};
  for (const f of ['sqlite3.c', 'sqlite3.h', 'sqlite3ext.h', 'shell.c']) files[`sqlite/${f}`] = text(join(amal, f));
  files['sqlite/speedtest1.c'] = text(join(p.extract, '1', 'sqlite-src-3540100', 'test', 'speedtest1.c'));
  files['sqlite/LICENSE.md'] = text(join(p.extract, '1', 'sqlite-src-3540100', 'LICENSE.md'));
  for (const f of ['vfs.c', 'sqltest.c', 'known.sql']) files[`ctk/${f}`] = text(join(ours, f));
  files['ctk/sqlite_repl.c'] = text(join(PROJECTS, 'sqlite', 'sqlite_repl.c'));
  const defines = p.m.defines ?? {};
  const licence = 'SQLite: public domain; our files (ctk/): MIT';
  return [
    {
      blob: 'sqlite',
      files,
      spec: spec({
        id: 'sqlite',
        title: 'SQLite: SQL console',
        about: 'SQLite 3.54.1, the whole amalgamation (250,000 lines), with a SQL console over :memory:',
        group: 'Real programs',
        licence,
        layout: 'run',
        focus: { file: 'ctk/sqlite_repl.c', fn: 'sqlite3VdbeExec' },
        compile: { sources: ['ctk/sqlite_repl.c', 'sqlite/sqlite3.c', 'ctk/vfs.c'], include: ['sqlite'], defines, target: 'wasm', optimize: true, trace: ['sqlite3VdbeExec', 'run'], options: { hosted: true } },
        run: { kind: 'sqlite', args: [':memory:'], stdin: '', files: {}, external: {} },
      }),
    },
    {
      blob: 'sqlite',
      files,
      spec: spec({
        id: 'sqlite-speedtest1',
        title: 'SQLite: speedtest1',
        about: "SQLite's own benchmark, speedtest1, on an in-memory database",
        group: 'Real programs',
        licence,
        layout: 'run',
        focus: { file: 'sqlite/speedtest1.c', fn: 'sqlite3VdbeExec' },
        compile: { sources: ['sqlite/speedtest1.c', 'sqlite/sqlite3.c', 'ctk/vfs.c'], include: ['sqlite'], defines, target: 'wasm', optimize: true, trace: ['sqlite3VdbeExec'], options: { hosted: true } },
        run: { kind: 'wasi', args: ['--size', '2', '--memdb'], stdin: '', files: {}, external: {} },
      }),
    },
  ];
}

function doom(log: (s: string) => void): GatheredProject[] {
  const p = fetched('doom', log);
  const prog = programs(p.m).find(x => x.name === 'doom');
  if (!prog) throw new Error('doom/manifest.json has no program doom');
  // the source tree: the manifest's include directory (its root is the extraction)
  const dg = join(p.src, (p.m.include ?? [])[0] ?? '');
  const files: Record<string, string> = {};
  for (const f of readdirSync(dg).sort()) if (/\.[ch]$/.test(f)) files[`doomgeneric/${f}`] = text(join(dg, f));
  for (const f of ['LICENSE', 'README.md']) files[`doomgeneric/${f}`] = text(join(dg, '..', f));
  const ours = join(REALWORLD, 'doom');
  // the playable platform layer in place of the headless one (build.ts); our other files keep their names
  const map = (full: string): string => {
    if (full.startsWith(dg + '/')) return `doomgeneric/${relative(dg, full)}`;
    if (basename(full) === 'doomgeneric_ctk_headless.c') return 'ctk/doomgeneric_ctk.c';
    if (full.startsWith(REALWORLD + '/')) return `ctk/${basename(full)}`;
    throw new Error(`doom: ${full} is neither doomgeneric's nor ours`);
  };
  const sources = expandSources(p, prog.sources).map(f => {
    const v = map(f);
    if (!files[v]) files[v] = text(v === 'ctk/doomgeneric_ctk.c' ? join(ours, 'doomgeneric_ctk.c') : f);
    return v;
  });
  if (!sources.includes('ctk/doomgeneric_ctk.c')) throw new Error('doom: the program has no platform layer to replace');
  const flags = [...(p.m.flags ?? []), ...(prog.flags ?? [])];
  const wad = join(p.extract, '1', 'freedoom-0.13.0', 'freedoom1.wad');
  if (!existsSync(wad)) throw new Error(`doom: ${wad} is missing`);
  return [
    {
      blob: 'doom',
      files,
      spec: spec({
        id: 'doom',
        title: 'Doom',
        about: 'doomgeneric (82 files) with our browser platform layer; plays Freedoom in a canvas',
        group: 'Real programs',
        licence: 'doomgeneric: GPL-2.0 (its source is in this page, with doomgeneric/LICENSE); Freedoom: BSD-3-Clause; our files (ctk/): MIT',
        layout: 'run',
        focus: { file: 'doomgeneric/r_draw.c', fn: 'R_DrawColumn' },
        compile: {
          sources,
          include: ['doomgeneric'],
          defines: { ...(p.m.defines ?? {}), ...(prog.defines ?? {}), CMAP256: '1' },
          target: 'wasm',
          optimize: true,
          trace: ['R_DrawColumn'],
          options: { hosted: true, wrapv: flags.includes('-fwrapv'), wrapvPointer: flags.includes('-fwrapv-pointer'), stackSize: prog.stackSize },
        },
        run: { kind: 'doom', args: ['-iwad', 'freedoom1.wad'], stdin: '', files: {}, external: { 'freedoom1.wad': 'Freedoom: Phase 1 0.13.0 (BSD-3-Clause), freedoom1.wad from freedoom-0.13.0.zip' } },
      }),
    },
  ];
}

/** the Freedoom WAD on disk (for workbench-full.html and the smoke test) */
export function freedoomWad(): string {
  return join(loadProject('doom').extract, '1', 'freedoom-0.13.0', 'freedoom1.wad');
}

export function gatherProjects(log: (s: string) => void = () => {}): GatheredProject[] {
  return [...gatherExamples(), ...sqlite(log), ...doom(log)];
}
