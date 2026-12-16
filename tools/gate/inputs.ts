// inputs.ts — what each suite reads, declared (CTK-029 design §6.6; docs/user-guide.md §5), and the fingerprint
// of those inputs on a tree. Selection follows the declarations (select.ts), the catalogue fingerprints its families
// with the same function (src/inputs.ts), and every job of gated runs enforced (job.ts): in a copy of the tree that holds
// only its inputs, where a read of any other file of the tree fails, naming the file ("read outside its inputs").
//
// A suite's inputs are:
//
//   1. its own workspaces (Suite.workspaces), all of each, or the paths `inputs.own` names inside each;
//   2. every workspace those depend on (package.json dependencies, transitively), each by what its dependents read of
//      it: by default everything but its tests and documents (LIB_DEFAULT), and what the configuration's input rules
//      add for that workspace (`g.inputRule('apps/c', ['!corpus/**'])`);
//   3. the root files every suite reads (ROOTS: npm's package.json and package-lock.json), and other paths of the tree
//      it names in `inputs.paths` (globs from the repository's root);
//   4. third-party data (Suite.data, Suite.fetch), by its pinned sha256 (the configuration's `g.dataPins`);
//   5. toolchains (`inputs.tools`, default node), by the host's versions (agent.ts toolchain());
//   6. for a suite run through npm (`inputs.npm`): the workspace list. npm reads every workspace's package.json to find
//      the workspaces; the files are in its copy, but what it depends on is the list (each workspace's directory and
//      name, NPM): another workspace's package.json reaches it only when that changes (select.ts, changeAgainst), as
//      roots.ts reads the root files.
//
// Globs: `*` is any run of characters within a path segment, `**` any number of segments; a pattern starting with `!`
// takes paths away. A directory pattern without a glob (`src`) is the directory and everything in it.
//
// The fingerprint (`ctk-inputs/6`) is a hash of the tree's git object ids of the declared files, the data's pins and
// the declared tools' versions, and of how the suite is run: its definition as the configuration resolved it (argv,
// lister, environment, cwd, report, engine, prefix; not its expectations, which the verdict applies to the records
// afterwards, nor which .gate.d/ file declared it, nor what only schedules it: its timeout, minutes, worker counts
// (`jobs`, `upTo`, `batch`: `{jobs}` is the grant, which varies from job to job anyway), memory and preemption hints.
// CTK-JS-010: a timeout raised from 35 to 40 minutes changed apps/js's key and re-ran it whole), the harness every job runs through (HARNESS_FILES: the
// code a job imports and the reporter, in the tree), and what the caller adds (src/inputs.ts: the jobs' environment on
// the hosts of the architecture, and the worktree's `.local` configuration files when there are any). Equal
// fingerprints are the same work, so gated may reuse one tree's passes on another (CTK-029 design §6.6). One that misses
// a part (data without a pin, a toolchain not known) ends in `?`: it is not comparable across trees, and gated keys such
// a demand by tree.

import { createHash } from 'node:crypto';
import type { Workspace } from './select.ts';
import type { Suite, Tool } from './types.ts';

/** what every suite reads outside the workspaces: npm and node_modules come from these */
export const ROOTS = ['package.json', 'package-lock.json'];

/** what a workspace's dependents read of it, relative to it: by default its package without tests and documents; the
 * configuration's input rules append to this per workspace (`g.inputRule`) */
export const LIB_DEFAULT = ['**', '!test/**', '!tests/**', '!docs/**', '!**/*.md'];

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
  /** why it is not run in a copy of its inputs (it takes all non-inert paths as well as its declarations) */
  unenforced?: string;
  /** an unenforced suite: the paths it reads only by declaration (the configuration's `g.inert`) */
  inert?: string[];
  /** a hash of how it runs (its definition without expectations and scheduling hints): part of the fingerprint */
  definition?: string;
}

/** the fields of a suite that say how it runs; the rest (expectations, minutes, tiers) judge or schedule it */
/** what of a suite's definition can change what runs or what it reports: in its fingerprint. Not its `jobs`, `upTo`,
 * `batch`, `timeout`, `minutes`, `memoryHeavy`, `tiers`, `optIn`, `failuresAllowed` or `expect`: they schedule it, or
 * judge its records afterwards (CTK-JS-010) */
const DEFINITION = ['cwd', 'argv', 'list', 'env', 'report', 'engine', 'prefix'] as const;

/** the harness every job runs through: the files of the gate (in the tree under test: the executor runs the tree's
 * own job code) that `agent.ts --job` imports, and the node:test reporter it loads. A test keeps this list equal to the
 * import closure of agent.ts and job.ts (test/enforce.test.ts). */
export const HARNESS_FILES = ['agent', 'batches', 'enforce', 'inputs', 'items', 'job', 'lock', 'prepare', 'proc', 'reap', 'records', 'reporter', 'select', 'roots', 'types', 'verdict'].map(f => `${f}.ts`);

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
export function resolve(
  s: Pick<Suite, 'name' | 'workspaces' | 'data' | 'fetch' | 'inputs'> & Partial<Pick<Suite, (typeof DEFINITION)[number]>>,
  ws: Workspace[],
  o: { rules?: Record<string, string[]>; inert?: string[] } = {},
): Resolved {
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
  for (const d of [...seen].filter(d => !own.includes(d)).sort()) globs.push(...under(d, [...LIB_DEFAULT, ...(o.rules?.[d] ?? [])]));
  for (const w of own) globs.push(...under(w, s.inputs?.own ?? ['**']));
  globs.push(...(s.inputs?.paths ?? []));
  return {
    suite: s.name,
    globs,
    own,
    workspaces: [...seen].sort(),
    data: [...(s.fetch ?? []), ...(s.data ?? [])],
    tools: s.inputs?.tools ?? TOOLS_DEFAULT,
    ...(s.inputs?.npm ? { npm: ws.map(w => `${w.dir}=${w.name}`).sort() } : {}),
    ...(s.inputs?.unenforced ? { unenforced: s.inputs.unenforced, inert: o.inert ?? [] } : {}),
    ...(s.argv ? { definition: createHash('sha256').update(JSON.stringify(DEFINITION.map(k => [k, s[k] ?? null]))).digest('hex').slice(0, 16) } : {}),
  };
}

const matchers = new Map<string, (p: string) => boolean>();
/** Compile once per scan. Unenforced suites also read every non-inert path. */
export function reader(r: Resolved): (path: string) => boolean {
  const k = r.globs.join('\0');
  let m = matchers.get(k);
  if (!m) matchers.set(k, (m = matcher(r.globs)));
  const matches = m;
  return path => {
    if (r.unenforced && !(r.inert ?? []).some(p => path.startsWith(p))) return true;
    return path === NPM ? !!r.npm : matches(path);
  };
}

export function reads(r: Resolved, path: string): boolean {
  return reader(r)(path);
}

/** the files of a tree a suite's copy holds: what it reads, and for npm every workspace's package.json */
export function filesOf(r: Resolved, files: Iterable<string>): string[] {
  const npm = new Set((r.npm ?? []).map(x => `${x.slice(0, x.indexOf('='))}/package.json`));
  const includes = reader(r);
  return [...files].filter(f => includes(f) || npm.has(f));
}

// ------------------------------------------------------------------ the fingerprint

/** a tree as git sees it: path → object id (cache.ts treeIndex) */
export type TreeIndex = Map<string, string>;

/** the host's versions of the tools (agent.ts toolchain(): `node`, and `tools`) */
export type ToolVersions = Partial<Record<Tool, string | null>>;

export interface FingerprintOptions {
  /** where the gate is in the tree (`tools/gate`): its HARNESS_FILES there are the harness */
  tool: string;
  /** lines the caller adds (src/inputs.ts: the jobs' environment, the worktree's `.local` configuration) */
  extra?: string[];
}

/** the fingerprint of a suite's inputs on a tree: 16 hex digits, and `?` when a part is not known (data without a pin,
 * no toolchain given): such a fingerprint is not comparable across trees */
export function fingerprint(r: Resolved, tree: TreeIndex, pins: Record<string, string>, toolchain: ToolVersions | null, o: FingerprintOptions): string {
  const h = createHash('sha256').update('ctk-inputs/6\0');
  const harness = new Set(HARNESS_FILES.map(f => (o.tool ? `${o.tool}/${f}` : f)));
  let unknown = false;
  const inputs = [...tree.keys()].filter(reader(r)).sort();
  for (const path of inputs) h.update(`f ${path}\0${tree.get(path)}\0`);
  // how it runs: its definition and the harness
  if (r.definition) h.update(`s ${r.definition}\0`);
  for (const path of [...harness].sort()) if (tree.has(path)) h.update(`h ${path}\0${tree.get(path)}\0`);
  for (const x of o.extra ?? []) h.update(`x ${x}\0`);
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
