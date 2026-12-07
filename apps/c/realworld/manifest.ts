// manifest.ts — what the real-world harness knows about a project: apps/c/realworld/<name>/manifest.json, written by
// us (never taken from the project), with the files we add beside it (configuration headers, port layers, inputs).
//
// A path in a manifest is in the project's source tree (the archive's extraction, under `root`) unless it starts with
// `ours:`, which is our directory (apps/c/realworld/<name>/), or `gen:`, the directory the manifest's `generate` module
// writes (MicroPython's generated headers: <work>/<name>/gen). A source path may end in a `*` pattern in its last
// name. A program with `each` stands for one program per word, `{}` replaced by the word in every string.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** interp, native, rv32emu: run.ts; v8: ctk-c's program emitted as Wasm, on node's own WebAssembly (V8) */
export const ENGINES = ['interp', 'native', 'rv32emu', 'v8'] as const;
/** the engines a campaign runs unless told otherwise: native only (the user, 2026-12-07: "native only by default"; the
 * interpreter and the RV32 emulator are the slow engines, run when asked for with --engines, as v8 is) */
export const DEFAULT_ENGINES: Engine[] = ['native'];
export type Engine = (typeof ENGINES)[number];

/** a downloaded archive: where it comes from and its sha256 (an archive with another hash is refused) */
export interface Archive {
  url: string;
  sha256: string;
  /** the name it is stored under in $CTK_THIRD_PARTY/archives (default: the URL's last name) */
  file?: string;
}

/** a file or a directory copied into a run's fresh directory (`to` defaults to `from`'s path without `ours:`) */
export interface FileSpec {
  from: string;
  to?: string;
}

/** what makes a run pass */
export interface Check {
  /** the exit code (default 0) */
  exit?: number;
  /** stdout, all of it, equals this file's bytes (a manifest path: MicroPython's tests/*.py.exp) */
  stdoutFile?: string;
  /** stdout equals this text (latin1); the campaign fills it from stdoutFile */
  stdoutEquals?: string;
  /** strings stdout must contain, and must not */
  stdoutContains?: string[];
  stdoutNotContains?: string[];
  /** nothing on stderr (QuickJS reports an exception thrown by a timer's callback there, and still exits with 0) */
  stderrEmpty?: boolean;
  /** strings stderr must contain (Doom's timedemo reports its result through I_Error, on stderr) */
  stderrContains?: string[];
  /** stdout, the exit code and the `outputs` equal the reference build's (clang + ctk-c's library, run natively) */
  reference?: boolean;
  /** regular expressions: lines of stdout dropped before the comparison with the reference (timings) */
  ignoreLines?: string[];
  /** files of the run's directory that must equal the reference run's */
  outputs?: string[];
}

export interface RunSpec {
  name: string;
  /** argv after the program's name */
  args?: string[];
  /** a file whose bytes are stdin */
  stdin?: string;
  /** what the run's directory holds before the run */
  files?: FileSpec[];
  mkdirs?: string[];
  /** the environment, NAME=value */
  env?: string[];
  check: Check;
  /** milliseconds per engine (defaults in run.ts) */
  timeout?: Partial<Record<Engine | 'ref', number>>;
  /** the RV32 emulator's instruction budget for this run (default: EmuRuntime's, 2e9); the timeout still applies */
  rv32Steps?: number;
  /** the engines this run is for (default: all) */
  engines?: Engine[];
}

export interface ProgramSpec {
  name: string;
  /** one program per word, `{}` replaced by it */
  each?: string[];
  sources: string[];
  /** -I directories, before the manifest's */
  include?: string[];
  /** -D definitions, over the manifest's */
  defines?: Record<string, string>;
  /** clang's extra flags for the reference build */
  refFlags?: string[];
  /** how the authors mean the code to be compiled, after the manifest's (-fwrapv, -fwrapv-pointer: build.ts) */
  flags?: string[];
  stackSize?: number;
  runs: RunSpec[];
  /** the program's timed workload (tools/bench, programs.ts): built again with `defines`, run with the run's fields */
  workload?: Workload;
}

/** a timed run: a RunSpec (args, stdin, files, its check) plus the defines that size it and how often to run it */
export interface Workload extends Omit<RunSpec, 'name' | 'engines'> {
  defines?: Record<string, string>;
  /** runs per build (default 5); the median counts */
  repeat?: number;
}

/** a change we make so that the project builds, and why (a define that avoids a refused feature, say) */
export interface Workaround {
  define?: string;
  /** a flag of `flags` */
  flag?: string;
  what: string;
  why: string;
}

export interface Manifest {
  name: string;
  /** its place on the ladder (CTK-011's plan): projects run and are reported in this order */
  rung: number;
  title: string;
  version: string;
  licence: string;
  homepage: string;
  archives: Archive[];
  /** the source tree's directory inside the extraction ('' when the archive has no top directory) */
  root: string;
  /**
   * the port's changes to the source tree: unified diffs in our directory (`ours:` paths), applied with `patch -p1` in
   * `root` after the extraction (fetch.ts); the extraction is then <name>-<version>-patched-<hash of the patches>, so a
   * changed patch is a new extraction. For changes a define or a file of ours cannot make (chibicc's LP64 assumptions)
   */
  patches?: string[];
  include?: string[];
  defines?: Record<string, string>;
  refFlags?: string[];
  /**
   * how the authors mean the code to be compiled: -fwrapv (QuickJS's Makefile builds with it; Embench's random numbers
   * overflow a 32-bit long), -fwrapv-pointer (CoreMark steps a pointer past its block); build.ts maps them to ctk-c's
   * options and clang's flags
   */
  flags?: string[];
  programs: ProgramSpec[];
  workarounds?: Workaround[];
  notes?: string[];
  /** an `ours:` TypeScript module whose `generate(p: Project): string[]` writes files the build needs into `gen:`
   * before the programs are built (MicroPython's genhdr/), returning what it did; it reads the sources, runs nothing */
  generate?: string;
}

/** a manifest with its places on disk */
export interface Project {
  m: Manifest;
  /** apps/c/realworld/<name>/ */
  ours: string;
  /** $CTK_THIRD_PARTY/<name>-<version>/ (with patches: <name>-<version>-patched-<hash>/) */
  extract: string;
  /** the source tree: extract/root */
  src: string;
  /** the directory `gen:` names (the campaign's <work>/<name>/gen) */
  gen: string;
}

const here = dirname(fileURLToPath(import.meta.url));
/** apps/c/realworld */
export const REALWORLD = here;
/** the repository */
export const REPO = join(here, '..', '..', '..');

/** $CTK_THIRD_PARTY, or _third_party beside the repository */
export function thirdParty(): string {
  return process.env['CTK_THIRD_PARTY'] || join(REPO, '..', '_third_party');
}

/** the archive's file name in $CTK_THIRD_PARTY/archives */
export function archiveName(a: Archive): string {
  return a.file ?? basename(new URL(a.url).pathname);
}

/** the names of the projects that have a manifest, in the order of the ladder (their `rung`, then their name) */
export function projectNames(dir: string = REALWORLD): string[] {
  const rung = (d: string) => (JSON.parse(readFileSync(join(dir, d, 'manifest.json'), 'utf8')) as Manifest).rung ?? 99;
  return readdirSync(dir)
    .filter(d => existsSync(join(dir, d, 'manifest.json')))
    .sort((a, b) => rung(a) - rung(b) || (a < b ? -1 : a > b ? 1 : 0));
}

/** the manifest of `name` (in `dir`, apps/c/realworld by default), checked */
export function loadProject(name: string, opts: { dir?: string; thirdParty?: string; work?: string } = {}): Project {
  const ours = join(opts.dir ?? REALWORLD, name);
  const m = JSON.parse(readFileSync(join(ours, 'manifest.json'), 'utf8')) as Manifest;
  const need = (ok: unknown, what: string) => {
    if (!ok) throw new Error(`${name}/manifest.json: ${what}`);
  };
  need(m.name === name, `name is ${JSON.stringify(m.name)}, the directory ${name}`);
  need(typeof m.rung === 'number', 'no rung');
  for (const k of ['title', 'version', 'licence', 'homepage'] as const) need(typeof m[k] === 'string' && m[k], `no ${k}`);
  need(Array.isArray(m.archives) && m.archives.length, 'no archives');
  for (const a of m.archives) need(typeof a.url === 'string' && /^[0-9a-f]{64}$/.test(a.sha256 ?? ''), `archive ${a.url}: a URL and a sha256 (64 hex digits)`);
  need(typeof m.root === 'string', 'no root');
  for (const x of m.patches ?? []) need(typeof x === 'string' && x.startsWith('ours:'), `patch ${x}: an ours: path`);
  need(Array.isArray(m.programs) && m.programs.length, 'no programs');
  for (const p of m.programs) {
    need(p.name && Array.isArray(p.sources) && p.sources.length, `program ${p.name}: a name and sources`);
    need(Array.isArray(p.runs) && p.runs.length, `program ${p.name}: no runs`);
    for (const r of p.runs) need(r.name && r.check, `program ${p.name}: a run needs a name and a check`);
  }
  let dirName = `${m.name}-${m.version}`;
  if (m.patches?.length) {
    const h = createHash('sha256');
    for (const x of m.patches) h.update(readFileSync(join(ours, x.slice(5)))).update('\0');
    dirName += `-patched-${h.digest('hex').slice(0, 12)}`;
  }
  const extract = join(opts.thirdParty ?? thirdParty(), dirName);
  const gen = join(opts.work ?? join(REALWORLD, '..', 'out', 'realworld'), m.name, 'gen');
  return { m, ours, extract, src: join(extract, m.root), gen };
}

/** `each` expanded: one program per word */
export function programs(m: Manifest): ProgramSpec[] {
  // `{}` replaced in strings only (an empty object is `{}` too)
  const subst = (x: unknown, w: string): unknown =>
    typeof x === 'string' ? x.split('{}').join(w) : Array.isArray(x) ? x.map(y => subst(y, w)) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, subst(v, w)])) : x;
  return m.programs.flatMap(p => {
    if (!p.each) return [p];
    const { each, ...rest } = p;
    return each.map(w => subst(rest, w) as ProgramSpec);
  });
}

/** a manifest path on disk */
export function pathOf(p: Project, path: string): string {
  return path.startsWith('ours:') ? join(p.ours, path.slice(5)) : path.startsWith('gen:') ? join(p.gen, path.slice(4)) : join(p.src, path);
}

/** a source list on disk, `*` patterns in the last name expanded (sorted); a pattern that matches nothing is an error */
export function expandSources(p: Project, list: string[]): string[] {
  return list.flatMap(s => {
    const full = pathOf(p, s);
    const name = basename(full);
    if (!name.includes('*')) return [full];
    const re = new RegExp(`^${name.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
    const dir = dirname(full);
    const found = existsSync(dir) ? readdirSync(dir).filter(f => re.test(f)).sort() : [];
    if (!found.length) throw new Error(`${p.m.name}: ${s} matches no file`);
    return found.map(f => join(dir, f));
  });
}
