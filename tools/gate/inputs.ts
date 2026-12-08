// inputs.ts — what each suite reads, declared (CTK-029 design §6.6; README.md, "Declared inputs"), and the fingerprint
// of those inputs on a tree. Selection follows the declarations (select.ts), gated's catalogue fingerprints its families
// with the same function, and an enforced run (agent.ts, `--enforce`) runs each job in a copy of the tree that holds
// only its inputs, where a read of any other file of the tree fails, naming the file ("read outside its inputs").
//
// A suite's inputs are:
//
//   1. its own workspaces (Suite.workspaces), all of each, or the paths `inputs.own` names inside each;
//   2. every workspace those depend on (package.json dependencies, transitively), each by what its dependents read of
//      it (LIB: by default everything but its tests and documents);
//   3. the root files every suite reads (ROOTS: npm's package.json and package-lock.json), and other paths of the tree
//      it names in `inputs.paths` (globs from the repository's root);
//   4. third-party data (Suite.data, Suite.specData), by its pinned sha256 (DATA_PINS: the manifests);
//   5. toolchains (`inputs.tools`, default node), by the host's versions (agent.ts toolchain());
//   6. for a suite run through npm (`inputs.npm`): the workspace list. npm reads every workspace's package.json to find
//      the workspaces; the files are in its copy, but what it depends on is the list (each workspace's directory and
//      name, NPM): another workspace's package.json reaches it only when that changes (select.ts, changeAgainst), as
//      roots.ts reads the root files.
//
// Globs: `*` is any run of characters within a path segment, `**` any number of segments; a pattern starting with `!`
// takes paths away. A directory pattern without a glob (`src`) is the directory and everything in it.
//
// The fingerprint is a hash of the tree's git object ids of the declared files, the data's pins and the declared
// tools' versions, and of how the suite is run: its definition in suites.ts (argv, lister, environment, cwd, report,
// timeout; not its expectations, which the verdict applies to the records afterwards) and the harness every job runs
// through (HARNESS_FILES: the code a job imports, the reporter, hosts.ts). Equal fingerprints are the same work, so gated may
// reuse one tree's passes on another (CTK-029 design §6.6). One that misses a part (data without a pin, a toolchain not
// known) ends in `?`: it is not comparable across trees, and gated keys such a demand by tree.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Workspace } from './select.ts';
import type { Suite, Tool } from './types.ts';

/** what every suite reads outside the workspaces: npm and node_modules come from these */
export const ROOTS = ['package.json', 'package-lock.json'];

/** what a workspace's dependents read of it, relative to it: by default its package without tests and documents */
export const LIB_DEFAULT = ['**', '!test/**', '!tests/**', '!docs/**', '!**/*.md'];
export const LIB: Record<string, string[]> = {
  // the corpora's runners are not part of the compiler its dependents import
  'apps/c': [...LIB_DEFAULT, '!corpus/**'],
  // the benchmark results and the P4 firmware are apps/wasm's own (its sources import p4/host, the board's host side)
  'apps/wasm': [...LIB_DEFAULT, '!bench/results/**', '!p4/firmware/**'],
};

/** a changed file that stands for "the workspace list changed" (a workspace added, removed or renamed, or a package.json
 * that does not parse): what npm's suites read of the other workspaces' package.json (select.ts) */
export const NPM = 'npm:workspaces';

/** the tools a suite reads by default */
export const TOOLS_DEFAULT: Tool[] = ['node'];

/** a suite's inputs, resolved against the repository's workspaces */
export interface Resolved {
  suite: string;
  /** globs from the repository's root, in order (a `!` one takes paths away) */
  globs: string[];
  /** its own workspaces (directories) */
  own: string[];
  /** every workspace it reads (its own and their dependencies) */
  workspaces: string[];
  /** third-party data by name (`spec` for the spec suites' data) */
  data: string[];
  tools: Tool[];
  /** run through npm: every workspace's package.json is in its copy, and the workspace list (`dir=name`, sorted) is an
   * input (NPM) */
  npm?: string[];
  /** why it is not run in a copy of its inputs (its selection then takes every change but ticket files) */
  unenforced?: string;
  /** a hash of how it runs (its definition without expectations and scheduling hints): part of the fingerprint */
  definition?: string;
}

/** the fields of a suite that say how it runs; the rest (expectations, minutes, tiers) judge or schedule it */
const DEFINITION = ['cwd', 'argv', 'list', 'env', 'report', 'jobs', 'timeout', 'engine', 'prefix'] as const;

/** the harness every job runs through: what `agent.ts --job` (job.ts) and the old driver's agent import, the node:test
 * reporter they load, and hosts.ts (the hosts' environment for jobs). Not suites.ts (each suite's definition stands
 * for it), nor the driver, the planner's events, the ticket-reference check or the reports. A test keeps this list
 * equal to the import closure (test/enforce.test.ts). */
export const HARNESS_FILES = ['agent', 'enforce', 'hosts', 'inputs', 'items', 'job', 'lock', 'prepare', 'proc', 'reap', 'records', 'reporter', 'roots', 'schedule', 'select', 'types', 'verdict'].map(f => `tools/gate/${f}.ts`);
const HARNESS_SET = new Set(HARNESS_FILES);
export const HARNESS = (path: string): boolean => HARNESS_SET.has(path);

const esc = (s: string) => s.replace(/[.+^$()|[\]\\{}?]/g, '\\$&');

/** a glob from the root as a regular expression; a pattern without a glob also takes what is under it */
export function globRe(glob: string): RegExp {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === '*' && glob[i + 1] === '*') {
      // `**/` any number of segments (none included); a final `**` anything
      if (glob[i + 2] === '/') {
        re += '(?:.*/)?';
        i += 2;
      } else {
        re += '.*';
        i += 1;
      }
    } else if (c === '*') re += '[^/]*';
    else re += esc(c);
  }
  return new RegExp(`^${re}${glob.includes('*') ? '' : '(?:/.*)?'}$`);
}

/** a matcher for a list of globs: a path matches when the last pattern that decides about it is not a `!` one */
export function matcher(globs: string[]): (path: string) => boolean {
  const rules = globs.map(g => (g.startsWith('!') ? { neg: true, re: globRe(g.slice(1)) } : { neg: false, re: globRe(g) }));
  return path => {
    let hit = false;
    for (const r of rules) if (r.re.test(path)) hit = !r.neg;
    return hit;
  };
}

const under = (dir: string, globs: string[]) => globs.map(g => (g.startsWith('!') ? `!${dir}/${g.slice(1)}` : `${dir}/${g}`));

/** a suite's declared inputs against the workspaces */
export function resolve(s: Pick<Suite, 'name' | 'workspaces' | 'data' | 'specData' | 'inputs'> & Partial<Pick<Suite, (typeof DEFINITION)[number]>>, ws: Workspace[]): Resolved {
  const byName = new Map(ws.map(w => [w.name, w]));
  const byDir = new Map(ws.map(w => [w.dir, w]));
  const seen = new Set<string>();
  const visit = (dir: string) => {
    if (seen.has(dir)) return;
    seen.add(dir);
    for (const d of byDir.get(dir)?.deps ?? []) {
      const w = byName.get(d);
      if (w) visit(w.dir);
    }
  };
  for (const w of s.workspaces) visit(w);
  const own = [...s.workspaces];
  // dependencies first, so that a suite's own declaration of a workspace decides over what dependents read of it
  const globs = [...ROOTS];
  for (const d of [...seen].filter(d => !own.includes(d)).sort()) globs.push(...under(d, LIB[d] ?? LIB_DEFAULT));
  for (const w of own) globs.push(...under(w, s.inputs?.own ?? ['**']));
  globs.push(...(s.inputs?.paths ?? []));
  return {
    suite: s.name,
    globs,
    own,
    workspaces: [...seen].sort(),
    data: [...(s.specData ? ['spec'] : []), ...(s.data ?? [])],
    tools: s.inputs?.tools ?? TOOLS_DEFAULT,
    ...(s.inputs?.npm ? { npm: ws.map(w => `${w.dir}=${w.name}`).sort() } : {}),
    ...(s.inputs?.unenforced ? { unenforced: s.inputs.unenforced } : {}),
    ...(s.argv ? { definition: createHash('sha256').update(JSON.stringify(DEFINITION.map(k => [k, s[k] ?? null]))).digest('hex').slice(0, 16) } : {}),
  };
}

const matchers = new Map<string, (p: string) => boolean>();
/** whether a suite reads a path of the tree (an unenforced suite: every path but ticket files) */
export function reads(r: Resolved, path: string): boolean {
  if (r.unenforced) return !path.startsWith('ttmp/');
  if (path === NPM) return !!r.npm;
  const k = r.globs.join('\0');
  let m = matchers.get(k);
  if (!m) matchers.set(k, (m = matcher(r.globs)));
  return m(path);
}

/** the files of a tree a suite's copy holds: what it reads, and for npm every workspace's package.json */
export function filesOf(r: Resolved, files: Iterable<string>): string[] {
  const npm = new Set((r.npm ?? []).map(x => `${x.slice(0, x.indexOf('='))}/package.json`));
  return [...files].filter(f => reads(r, f) || npm.has(f));
}

// ------------------------------------------------------------------ data

interface Pin {
  name: string;
  sha256: string;
}

/** third-party data by name → its pinned sha256 (several archives: their sha256s joined), from the manifests that
 * fetch them: apps/c/libc/fetch.ts, apps/wasm/src/spec/data.ts, apps/c/realworld/<project>/manifest.json. They are read
 * from `repo` when asked for (not imported: the agent, and a gate's test repository, have no apps/) */
export function dataPins(repo: string): Record<string, string> {
  const pins: Record<string, string> = {};
  const load = (f: string): Record<string, unknown> => (existsSync(`${repo}/${f}`) ? (createRequire(import.meta.url)(`${repo}/${f}`) as Record<string, unknown>) : {});
  const libc = load('apps/c/libc/fetch.ts');
  for (const k of ['WASI_LIBC', 'LIBC_TEST', 'COMPILER_RT']) {
    const p = libc[k] as Pin | undefined;
    if (p) pins[p.name] = p.sha256;
  }
  const spec = load('apps/wasm/src/spec/data.ts')['SPEC_DATA'] as Pin | undefined;
  if (spec) pins['spec'] = spec.sha256;
  const dir = `${repo}/apps/c/realworld`;
  if (existsSync(dir))
    for (const p of readdirSync(dir).sort()) {
      const f = `${dir}/${p}/manifest.json`;
      if (!existsSync(f)) continue;
      const m = JSON.parse(readFileSync(f, 'utf8')) as { name: string; version: string; archives?: { sha256: string }[]; patches?: string[] };
      const sums = (m.archives ?? []).map(a => a.sha256).join('+');
      // the extraction's name (suites.ts): with patches, their hash is in the name already
      pins[`${m.name}-${m.version}`] = sums;
      if (m.patches?.length) {
        const h = createHash('sha256');
        for (const x of m.patches) h.update(readFileSync(`${dir}/${p}/${x.slice(5)}`)).update('\0');
        pins[`${m.name}-${m.version}-patched-${h.digest('hex').slice(0, 12)}`] = sums;
      }
    }
  return pins;
}

// ------------------------------------------------------------------ the fingerprint

/** a tree as git sees it: path → object id (cache.ts treeIndex) */
export type TreeIndex = Map<string, string>;

/** the host's versions of the tools (agent.ts toolchain(): `node`, and `tools`) */
export type ToolVersions = Partial<Record<Tool, string | null>>;

/** the fingerprint of a suite's inputs on a tree: 16 hex digits, and `?` when a part is not known (data without a pin,
 * no toolchain given): such a fingerprint is not comparable across trees */
export function fingerprint(r: Resolved, tree: TreeIndex, pins: Record<string, string>, toolchain: ToolVersions | null): string {
  const h = createHash('sha256').update('ctk-inputs/3\0');
  let unknown = false;
  const sorted = [...tree].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [path, id] of sorted.filter(([p]) => reads(r, p))) h.update(`f ${path}\0${id}\0`);
  // how it runs: its definition and the harness
  if (r.definition) h.update(`s ${r.definition}\0`);
  for (const [path, id] of sorted.filter(([p]) => HARNESS(p))) h.update(`h ${path}\0${id}\0`);
  // npm: the workspace list, not the package.json files' other contents
  for (const w of r.npm ?? []) h.update(`n ${w}\0`);
  for (const d of [...r.data].sort()) {
    const pin = pins[d];
    if (!pin) unknown = true;
    h.update(`d ${d}\0${pin ?? '?'}\0`);
  }
  for (const t of [...r.tools].sort()) {
    const v = toolchain?.[t];
    if (v === undefined) unknown = true;
    h.update(`t ${t}\0${v ?? '-'}\0`);
  }
  return `${h.digest('hex').slice(0, 16)}${unknown ? '?' : ''}`;
}
