// select.ts — what a change reaches (the planner's reading of a change: src/plan.ts). Selection follows declared facts
// only: each suite's declared inputs (inputs.ts: its workspaces, the parts of them it reads, what they depend on, root
// files), three root files read precisely (roots.ts), and the configuration's inert paths (`g.inert`: in this
// repository ttmp/, which no workspace's code names, checked by refs.ts); never a trace of which files a run happened to
// read (a wrong impact graph would be a new source of false greens). The declarations are checked: every job of gated
// runs enforced, and fails when it reads a file of the tree outside them.
//
//   - a changed file reaches the suites whose declared inputs hold it (a workspace's file reaches the suites of that
//     workspace and of the workspaces that depend on it, unless they declare they read less of it: tests and documents
//     are their own workspace's, a real-world project's directory is its own suites');
//   - a change under an inert path reaches only families that declare it;
//   - the root package.json, package-lock.json and any .gitignore: what roots.ts finds they reach (a workspace's entry:
//     as a change to its package.json; anything else: every suite);
//   - any other file outside the workspaces reaches the suites that declare it;
//   - the workspace list (a workspace removed or renamed, or added without a lock file that registers it alone): every
//     suite run through npm (inputs.ts NPM; roots.ts rule 4; without git, any workspace's package.json changes it). A
//     workspace added with that lock file reaches its own suites only.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NPM, reader } from './inputs.ts';
import type { Resolved } from './inputs.ts';
import { rootReach } from './roots.ts';
import type { Reach } from './roots.ts';

export interface Workspace {
  dir: string;
  name: string;
  /** the names of the workspaces it depends on */
  deps: string[];
}

/** the directories of workspace entries (`apps/*` or a directory) that hold a package.json, in `repo` */
export function expandWorkspaces(repo: string, entries: string[]): string[] {
  return entries.flatMap(w =>
    (w.endsWith('/*') && existsSync(join(repo, w.slice(0, -2)))
      ? readdirSync(join(repo, w.slice(0, -2)))
          .sort()
          .map(d => `${w.slice(0, -2)}/${d}`)
      : [w]
    ).filter(d => existsSync(join(repo, d, 'package.json'))),
  );
}

/** the workspaces of the repository at `repo`, in the order of its package.json */
export function readWorkspaces(repo: string): Workspace[] {
  const pkg = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')) as { workspaces?: string[] };
  const out: Workspace[] = [];
  for (const dir of expandWorkspaces(repo, pkg.workspaces ?? [])) {
    const p = JSON.parse(readFileSync(join(repo, dir, 'package.json'), 'utf8')) as { name: string; dependencies?: object; devDependencies?: object };
    out.push({ dir, name: p.name, deps: Object.keys({ ...p.dependencies, ...p.devDependencies }) });
  }
  const names = new Set(out.map(w => w.name));
  for (const w of out) w.deps = w.deps.filter(d => names.has(d));
  return out;
}

/** the commit a branch's changes are counted from: where HEAD (or `head`) left `base` */
export const mergeBase = (repo: string, base: string, head = 'HEAD'): string =>
  execFileSync('git', ['-C', repo, 'merge-base', head, base], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

// A move deletes one input and adds another. --name-only alone can hide the deletion.
export function changedFiles(repo: string, base: string, tree?: string): string[] {
  const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });
  const diff = git('diff', '--no-renames', '--name-only', '-z', base, ...(tree ? [tree] : []), '--').split('\0');
  const untracked = tree ? [] : git('ls-files', '-z', '-o', '--exclude-standard').split('\0');
  return [...new Set([...diff, ...untracked].filter(Boolean))].sort();
}

export interface Affected {
  /** a root file's change reaches every suite */
  all: boolean;
  /** changed paths for input matching, including explicit paths under inert directories. A root file counts as the package.json of each
   * workspace it reaches; the paths whose ignore status a .gitignore changed */
  files: string[];
  /** workspaces with a changed file (not Markdown) */
  direct: Set<string>;
  /** workspaces with a changed Markdown file */
  docs: Set<string>;
  /** the changed files outside the workspaces (a root file with why it reaches everything) */
  outside: string[];
  /** root files read precisely, and what each reaches */
  roots: string[];
  /** the workspaces, to resolve the suites' inputs against */
  ws: Workspace[];
}

/** what a set of changed files affects; `roots`: what the root files read precisely reach (roots.ts). A changed root
 * file roots does not say about is read by every suite (package.json, package-lock.json), or reaches everything
 * (.gitignore: which untracked files a copy holds) */
export function affected(ws: Workspace[], files: string[], roots: Map<string, Reach> = new Map(), inert: string[] = []): Affected {
  const direct = new Set<string>();
  const docs = new Set<string>();
  const outside: string[] = [];
  const reached: string[] = [];
  const out = new Set<string>();
  let all = false;
  const byDepth = [...ws].sort((a, b) => b.dir.length - a.dir.length);
  const wsOf = (f: string) => byDepth.find(x => f.startsWith(`${x.dir}/`));
  const isIgnore = (f: string) => f === '.gitignore' || f.endsWith('/.gitignore');
  for (const f of files) {
    if (inert.some(p => f.startsWith(p))) {
      // An explicitly selected file is still an input. Skip broad workspace and root-file rules.
      out.add(f);
      continue;
    }
    const w = wsOf(f);
    const r = f === NPM ? undefined : roots.get(f);
    if (w) (f.endsWith('.md') ? docs : direct).add(w.dir);
    if (r && 'all' in r) {
      outside.push(`${f} (${r.all})`);
      all = true;
    } else if (r) {
      for (const d of r.dirs) {
        direct.add(d);
        out.add(`${d}/package.json`);
      }
      reached.push(`${f}: ${r.dirs.join(', ') || 'nothing'}`);
      continue;
    } else if (!w) {
      if (isIgnore(f)) {
        outside.push(`${f} (which untracked files a copy holds: not known without git)`);
        all = true;
      } else outside.push(f);
    }
    out.add(f);
  }
  // the workspace list npm reads: roots.ts says whether it changed; without it, any workspace's package.json may have
  const npm = roots.get(NPM);
  if (npm ? 'all' in npm : files.some(f => ws.some(w => f === `${w.dir}/package.json`))) {
    out.add(NPM);
    reached.push(`the workspace list: ${npm && 'all' in npm ? npm.all : 'a workspace package.json changed (not compared without git)'}`);
  }
  return { all, files: [...out].sort(), direct, docs, outside, roots: reached, ws };
}

/** a change of the repository at `repo` against `base` (from the merge base): the worktree's (or the commit `head`'s)
 * changed files, or `changed` as given, and what the root files among them reach. Without a merge base (no git, an
 * unknown base) the root files are not read precisely */
export function changeAgainst(repo: string, o: { base: string; head?: string; snapshot?: { hash: string; head: string }; changed?: string[]; git: boolean }): { files: string[]; roots: Map<string, Reach>; mergeBase: string | null } {
  let mb: string | null = null;
  if (o.git)
    try {
      mb = mergeBase(repo, o.base, o.head ?? o.snapshot?.head);
    } catch {
      // no base to compare with
    }
  if (!o.changed && !mb) throw new Error(`no merge base with ${o.base}: give the changed files (--changed)`);
  const tree = o.snapshot?.hash ?? o.head;
  let files = o.changed ?? changedFiles(repo, mb!, tree);
  let roots = new Map<string, Reach>();
  if (mb && tree) {
    const ws = readWorkspaces(repo).map(w => w.dir);
    const r = rootReach(repo, mb, files, ws, e => expandWorkspaces(repo, e), { tree, worktree: !!o.snapshot });
    roots = r.reach;
    if (r.extra.length) files = [...new Set([...files, ...r.extra])].sort();
  }
  return { files, roots, mergeBase: mb };
}

/** whether a change reaches a family (it reads a changed file), and whether it changed one of the family's own
 * workspaces */
export function reachOf(a: Affected, r: Resolved): { reached: boolean; own: boolean } {
  if (a.all) return { reached: true, own: r.own.some(w => a.direct.has(w) || a.docs.has(w)) };
  const hit = a.files.filter(reader(r));
  return { reached: hit.length > 0, own: hit.some(f => r.own.some(w => f.startsWith(`${w}/`))) };
}

/** a suite name against a pattern: equal, a prefix up to a slash (`spec` takes `spec/native`), or a `*` glob */
export function matches(name: string, pattern: string): boolean {
  if (pattern.includes('*')) return new RegExp(`^${pattern.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`).test(name);
  return name === pattern || name.startsWith(`${pattern}/`);
}
