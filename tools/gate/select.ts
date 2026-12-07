// select.ts — which suites a run takes, and where (README.md, "Tiers"). Affected selection is conservative: it uses
// only the workspaces' package.json dependencies and each suite's declared workspaces, never a trace of which files
// a run happened to read (a wrong impact graph would be a new source of false greens).
//
//   - a changed file inside a workspace affects that workspace and every workspace that depends on it, transitively;
//   - a change under ttmp/, or to a Markdown file, affects nothing;
//   - any other change (tools/uu, the root package.json or lockfile, .gitignore …) affects everything;
//   - quick: the type-check of every affected workspace, and the tests of the workspaces changed themselves, on the
//     laptop; affected: every suite whose workspaces are affected, on its hosts; full: every suite but the opt-in ones.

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

/** a change that affects nothing */
export const ignored = (f: string): boolean => f.startsWith('ttmp/') || f.endsWith('.md');

export interface Affected {
  /** a change outside every workspace: everything is affected */
  all: boolean;
  /** workspaces changed themselves */
  direct: Set<string>;
  /** those and every workspace that depends on them, transitively (directories) */
  dirs: Set<string>;
  /** the files that made `all` true */
  outside: string[];
}

/** what a set of changed files affects */
export function affected(ws: Workspace[], files: string[]): Affected {
  const direct = new Set<string>();
  const outside: string[] = [];
  const byDepth = [...ws].sort((a, b) => b.dir.length - a.dir.length);
  for (const f of files) {
    if (ignored(f)) continue;
    const w = byDepth.find(x => f.startsWith(`${x.dir}/`));
    if (w) direct.add(w.dir);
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
  return { all, direct: all ? new Set(ws.map(w => w.dir)) : direct, dirs, outside };
}

export interface Selection {
  /** what runs where */
  runs: { host: Host; suites: Suite[] }[];
  notRun: { suite: string; why: string }[];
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
  /** architecture → host for this run */
  hostOf: Partial<Record<Arch, Host>>;
}

/** the suites a tier takes, each on the host of each of its architectures */
export function select(suites: Suite[], o: SelectOptions): Selection {
  const a = o.affected;
  const reaches = (s: Suite) => !a || a.all || s.workspaces.some(w => a.dirs.has(w));
  const changedItself = (s: Suite) => !a || a.all || s.workspaces.some(w => a.direct.has(w));
  let chosen = suites.filter(s => {
    if (!s.tiers.includes(o.tier)) return false;
    if (s.optIn && !(o.with ?? []).some(p => matches(s.name, p)) && !(o.only ?? []).some(p => matches(s.name, p))) return false;
    if (o.tier === 'full') return true;
    if (o.tier === 'affected') return reaches(s);
    // quick: tests of the workspaces changed themselves, type-checks of the others a change reaches
    return s.report === 'exit' ? reaches(s) : changedItself(s);
  });
  if (o.tier === 'quick') {
    const tested = new Set(chosen.filter(s => s.report !== 'exit').flatMap(s => s.workspaces));
    chosen = chosen.filter(s => s.report !== 'exit' || !s.workspaces.every(w => tested.has(w)));
  }
  if (o.only?.length) chosen = chosen.filter(s => o.only!.some(p => matches(s.name, p)));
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
  return { runs: [...runs.values()], notRun };
}
