// SQLite built by ctk-c into a WebAssembly module: the pinned release, downloaded, checked and patched by apps/c's
// fetchProject from sqlite/manifest.json, and compiled with c/ctk-sqlite.c in its translation unit.
//
// A build takes about half a minute, so it is cached under the SHA-256 of what decides its output: the C it reads and
// the compilers' own sources. Each build goes to a directory of its own that is renamed into place when complete, so
// processes that build at once (the test runner's files) never see half a build.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { compileProgram, decodeSource } from '@go-go-golems/ctk-c';
import { hosted } from '@go-go-golems/ctk-c/libc';
import { fetchProject } from '@go-go-golems/ctk-c/realworld/fetch';
import { loadProject, pathOf } from '@go-go-golems/ctk-c/realworld/manifest';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { Database } from './database.ts';
import type { Options } from './database.ts';

/** apps/sqlite */
const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
/** Where builds are kept unless $CTK_SQLITE_CACHE says otherwise. Git ignores it. */
export const CACHE = process.env['CTK_SQLITE_CACHE'] || join(APP, 'out');

export interface BuildOptions {
  readonly cache?: string;
  readonly log?: (line: string) => void;
}

/** Download, check, unpack and patch SQLite's source, unless it is there already. */
export function fetchSQLite({ log = () => {} }: BuildOptions = {}): void {
  const project = loadProject('sqlite', { dir: APP });
  if (existsSync(project.src)) log('there already: ' + project.src);
  else for (const line of fetchProject(project).log) log(line);
}

/** The module's bytes, from the cache or built now. The source has to be there: `fetchSQLite` gets it. */
export function buildSQLite({ cache = CACHE, log = () => {} }: BuildOptions = {}): Uint8Array<ArrayBuffer> {
  const project = loadProject('sqlite', { dir: APP });
  if (!existsSync(project.src)) throw Error("SQLite's source is not here. Run: npm run sqlite:fetch -w apps/sqlite");
  const dir = join(cache, 'sqlite-' + keyOf(project.src));
  const file = join(dir, 'sqlite.wasm');
  if (!existsSync(file)) {
    log('building SQLite into ' + dir);
    const start = performance.now();
    const [program] = project.m.programs;
    const { program: mid } = compileProgram(
      program.sources.map(s => pathOf(project, s)).map(path => ({ path, text: decodeSource(readFileSync(path)) })),
      {
        ...hosted(project.m.include!.map(i => pathOf(project, i))),
        defines: project.m.defines,
        stackSize: program.stackSize,
      },
    );
    // Code compiled later is called through the function table, so the table can grow and the host can reach it.
    mid.module.tables[0].limits.max = undefined;
    mid.module.exports.push({ name: '__indirect_function_table', kind: 'table', index: 0 });
    const bytes = wasmBinary(mid);
    const unfinished = dir + '.' + process.pid + '.tmp';
    mkdirSync(unfinished, { recursive: true });
    writeFileSync(join(unfinished, 'sqlite.wasm'), bytes);
    try {
      renameSync(unfinished, dir);
    } catch (e) {
      // another process has finished the same build
      rmSync(unfinished, { recursive: true, force: true });
      if (!existsSync(file)) throw e;
    }
    log('built SQLite in ' + Math.round(performance.now() - start) + ' ms: ' + bytes.length + ' bytes');
  }
  return new Uint8Array(readFileSync(file));
}

let module: WebAssembly.Module | undefined;
/** An empty database in the module that ctk-c builds. */
export function openDatabase(options: Options & BuildOptions = {}): Database {
  module ??= new WebAssembly.Module(buildSQLite(options));
  return new Database(module, options);
}

function keyOf(source: string): string {
  const packageOf = (name: string) =>
    dirname(fileURLToPath(import.meta.resolve('@go-go-golems/' + name + '/package.json')));
  const c = packageOf('ctk-c');
  const hash = createHash('sha256').update(readFileSync(join(APP, 'src', 'build.ts')));
  const inputs = [
    source,
    join(APP, 'c'),
    join(APP, 'sqlite'),
    join(c, 'src'),
    join(c, 'libc'),
    join(c, 'include'),
    ...['compiler-toolkit', 'ctk-mid', 'ctk-backend'].map(name => join(packageOf(name), 'src')),
  ];
  for (const path of inputs.flatMap(filesUnder))
    hash
      .update(path.slice(path.lastIndexOf('/') + 1))
      .update('\0')
      .update(readFileSync(path))
      .update('\0');
  return hash.digest('hex').slice(0, 16);
}
function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .flatMap(e =>
      e.isDirectory()
        ? filesUnder(join(dir, e.name))
        : /\.(c|h|ts|json|patch)$/.test(e.name)
          ? [join(dir, e.name)]
          : [],
    )
    .sort();
}
