// select.ts — which suites a run takes, and where (README.md, "Tiers"). Affected selection is conservative: it uses
// only the workspaces' package.json dependencies and each suite's declared workspaces, never a trace of which files
// a run happened to read (a wrong impact graph would be a new source of false greens).
//
//   - a changed file inside a workspace affects that workspace and every workspace that depends on it, transitively;
//   - a Markdown file inside a workspace affects that workspace's own tests (a test may check its documents: apps/query's
//     checks its README); one outside the workspaces affects nothing;
//   - a file under a ticket folder (ttmp/YYYY/MM/DD/ID--…) affects the workspaces whose files name that folder (code
//     that may read it: apps/query's README test runs a CTK-003 script), and everything when a file outside the
//     workspaces names it; other ttmp/ changes (diaries, designs, ticket scripts nothing names) affect nothing;
//   - any other change (tools/uu, the root package.json or lockfile, .gitignore …) affects everything;
//   - quick: the type-check of every affected workspace, and the tests of the workspaces changed themselves, on the
//     laptop; affected: every suite whose workspaces are affected, on its hosts; full: every suite but the opt-in ones.
//
// Native only by default (the user, 2026-12-07: "skip the rv32 emulator and interpreter unless explicitly requested",
// "native only by default"): a suite whose engine is the interpreter or the RV32 emulator runs only when asked for,
// with `--engines interp,rv32emu` or by its exact name in `--suites`. Their runs are the slow ones (the real-world
// ladder's took 35 minutes of a full run; its native runs take about three).

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Arch, Host, Suite, Tier } from './types.ts';

export interface Workspace {
  dir: string;
  name: string;
  /** the names of the workspaces it depends on */
  deps: string[];
}

/** the workspaces of the repository at `repo`, in the order of its package.json */
export function readWorkspaces(repo: string): Workspace[] {
  const pkg = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')) as { workspaces?: string[] };
  const out: Workspace[] = [];
  for (const w of pkg.workspaces ?? []) {
    const dirs = w.endsWith('/*')
      ? readdirSync(join(repo, w.slice(0, -2)))
          .sort()
          .map(d => `${w.slice(0, -2)}/${d}`)
      : [w];
    for (const dir of dirs) {
      const f = join(repo, dir, 'package.json');
      if (!existsSync(f)) continue;
      const p = JSON.parse(readFileSync(f, 'utf8')) as { name: string; dependencies?: object; devDependencies?: object };
      out.push({ dir, name: p.name, deps: Object.keys({ ...p.dependencies, ...p.devDependencies }) });
    }
  }
  const names = new Set(out.map(w => w.name));
  for (const w of out) w.deps = w.deps.filter(d => names.has(d));
  return out;
}

/** files that differ from `base` (committed or not) and untracked ones, relative to the repository */
export function changedFiles(repo: string, base: string): string[] {
  const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const mb = git('merge-base', 'HEAD', base).trim();
  const diff = git('diff', '--name-only', '-z', mb).split('\0');
  const untracked = git('ls-files', '-z', '-o', '--exclude-standard').split('\0');
  return [...new Set([...diff, ...untracked].filter(Boolean))].sort();
}

/** the folder of a ticket, as a path prefix: `ttmp/YYYY/MM/DD/ABC-1--` */
const TICKET = 'ttmp/[0-9]{4}/[0-9]{2}/[0-9]{2}/[A-Z][A-Z0-9]*-[0-9]+--';

/** the ticket folder a file is in, if any */
export const ticketOf = (f: string): string | undefined => new RegExp(`^${TICKET}`).exec(f)?.[0];

/** which files outside ttmp/ (Markdown aside) name a ticket folder, by the folder: code that may read it */
export function ticketReaders(repo: string): Map<string, string[]> {
  let out: string;
  try {
    out = execFileSync('git', ['-C', repo, 'grep', '--untracked', '-I', '-o', '--null', '-E', TICKET, '--', '.', ':!ttmp', ':!*.md'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 1 << 26,
    });
  } catch (e) {
    if ((e as { status?: number }).status === 1) return new Map(); // no match
    throw e;
  }
  const readers = new Map<string, string[]>();
  for (const line of out.split('\n')) {
    const [file, folder] = line.split('\0');
    if (!file || !folder) continue;
    const list = readers.get(folder) ?? [];
    if (!list.includes(file)) list.push(file);
    readers.set(folder, list);
  }
  return readers;
}

export interface Affected {
  /** a change outside every workspace: everything is affected */
  all: boolean;
  /** workspaces changed themselves */
  direct: Set<string>;
  /** those and every workspace that depends on them, transitively (directories) */
  dirs: Set<string>;
  /** workspaces with a changed Markdown file: their own tests run */
  docs: Set<string>;
  /** the files that made `all` true */
  outside: string[];
  /** ticket files that reach code, and the files that name their folder */
  tickets: string[];
}

/** what a set of changed files affects; `readers` names, per ticket folder, the files outside ttmp/ that name it (null:
 * unknown, outside a git checkout, so a ticket folder's file affects everything) */
export function affected(ws: Workspace[], files: string[], readers: Map<string, string[]> | null = new Map()): Affected {
  const direct = new Set<string>();
  const docs = new Set<string>();
  const outside: string[] = [];
  const tickets: string[] = [];
  const byDepth = [...ws].sort((a, b) => b.dir.length - a.dir.length);
  const wsOf = (f: string) => byDepth.find(x => f.startsWith(`${x.dir}/`));
  for (const f of files) {
    if (f.startsWith('ttmp/')) {
      if (!readers && ticketOf(f)) {
        outside.push(`${f} (no git checkout: which code reads ticket folders is unknown)`);
        continue;
      }
      const named = readers?.get(ticketOf(f) ?? '') ?? [];
      if (named.length) tickets.push(`${f} (named in ${named.join(', ')})`);
      for (const r of named) {
        const w = wsOf(r);
        if (w) direct.add(w.dir);
        else outside.push(`${f} (named in ${r})`);
      }
      continue;
    }
    const w = wsOf(f);
    if (f.endsWith('.md')) {
      if (w) docs.add(w.dir);
    } else if (w) direct.add(w.dir);
    else outside.push(f);
  }
  const all = outside.length > 0;
  const dirs = new Set(all ? ws.map(w => w.dir) : direct);
  for (let grew = !all; grew; ) {
    grew = false;
    const names = new Set(ws.filter(w => dirs.has(w.dir)).map(w => w.name));
    for (const w of ws)
      if (!dirs.has(w.dir) && w.deps.some(d => names.has(d))) {
        dirs.add(w.dir);
        grew = true;
      }
  }
  return { all, direct: all ? new Set(ws.map(w => w.dir)) : direct, dirs, docs, outside, tickets };
}

/** the engines whose suites run only when asked for */
export const ON_REQUEST = ['interp', 'rv32emu'];

export interface Selection {
  /** what runs where */
  runs: { host: Host; suites: Suite[] }[];
  notRun: { suite: string; why: string }[];
  /** suites the tier would take but left out for their engine (not asked for) */
  onRequest: string[];
}

/** a suite name against a pattern: equal, a prefix up to a slash (`spec` takes `spec/native`), or a `*` glob */
export function matches(name: string, pattern: string): boolean {
  if (pattern.includes('*')) return new RegExp(`^${pattern.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`).test(name);
  return name === pattern || name.startsWith(`${pattern}/`);
}

export interface SelectOptions {
  tier: Tier;
  /** null: no change information (everything is affected) */
  affected: Affected | null;
  /** suite patterns: only these (naming an opt-in suite selects it) */
  only?: string[];
  /** opt-in suites to add (patterns) */
  with?: string[];
  /** engines of ON_REQUEST to run as well (`--engines`) */
  engines?: string[];
  /** architecture → host for this run */
  hostOf: Partial<Record<Arch, Host>>;
}

/** the suites a tier takes, each on the host of each of its architectures */
export function select(suites: Suite[], o: SelectOptions): Selection {
  const a = o.affected;
  // a pattern that names no suite at all is a mistake, not an empty selection that passes
  for (const p of o.only ?? []) if (!suites.some(s => matches(s.name, p))) throw new Error(`--suites ${p}: no such suite`);
  for (const e of o.engines ?? []) if (!suites.some(s => s.engine === e)) throw new Error(`--engines ${e}: no suite runs on it`);
  const asked = (s: Suite) => !s.engine || !ON_REQUEST.includes(s.engine) || (o.engines ?? []).includes(s.engine) || (o.only ?? []).includes(s.name);
  // a workspace's own tests also run when one of its Markdown files changed
  const ownTests = (s: Suite) => !!a && s.report === 'node-test' && s.workspaces.some(w => a.docs.has(w));
  const reaches = (s: Suite) => !a || a.all || s.workspaces.some(w => a.dirs.has(w)) || ownTests(s);
  const changedItself = (s: Suite) => !a || a.all || s.workspaces.some(w => a.direct.has(w)) || ownTests(s);
  let chosen = suites.filter(s => {
    if (!s.tiers.includes(o.tier)) return false;
    if (s.optIn && !(o.with ?? []).some(p => matches(s.name, p)) && !(o.only ?? []).some(p => matches(s.name, p))) return false;
    if (o.tier === 'full') return true;
    if (o.tier === 'affected') return reaches(s);
    // quick: tests of the workspaces changed themselves, type-checks of the others a change reaches
    return s.report === 'exit' ? reaches(s) : changedItself(s);
  });
  // --suites first: only a test that will run may make a workspace's type-check redundant (PR #15 review)
  if (o.only?.length) chosen = chosen.filter(s => o.only!.some(p => matches(s.name, p)));
  const onRequest = chosen.filter(s => !asked(s)).map(s => s.name);
  chosen = chosen.filter(asked);
  if (o.tier === 'quick') {
    const tested = new Set(chosen.filter(s => s.report !== 'exit').flatMap(s => s.workspaces));
    chosen = chosen.filter(s => s.report !== 'exit' || !s.workspaces.every(w => tested.has(w)));
  }
  const runs = new Map<string, { host: Host; suites: Suite[] }>();
  const notRun: { suite: string; why: string }[] = [];
  for (const s of chosen)
    for (const arch of s.arch) {
      if (o.tier === 'quick' && arch !== 'x64') continue;
      const host = o.hostOf[arch];
      if (!host) {
        notRun.push({ suite: s.name, why: `no ${arch} host in this run` });
        continue;
      }
      if (!runs.has(host.name)) runs.set(host.name, { host, suites: [] });
      runs.get(host.name)!.suites.push(s);
    }
  return { runs: [...runs.values()], notRun, onRequest };
}
