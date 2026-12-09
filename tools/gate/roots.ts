// roots.ts — what a change to a root file reaches, for the planner (docs/user-guide.md §4.2, docs/config-api.md).
// The conservative default stays: a changed file outside the workspaces reaches everything. Three root files are read
// precisely instead, by simple rules, because most of their changes only register a workspace:
//
//   1. package.json, compared as parsed JSON: only `scripts` changed, or workspaces added: the added workspaces. Any
//      other difference (dependencies, overrides, engines, `type`, a workspace removed or renamed), or a file that does
//      not parse: everything.
//   2. package-lock.json: only the entries of workspaces (at their own paths), their links (node_modules/<name> →
//      the workspace) and the root entry's workspace list (growing) changed: those workspaces. Any other entry (a real
//      package's version, integrity or path), any other field, or a file that does not parse: everything.
//   3. a .gitignore (any): the untracked files whose ignore status differs between the two versions, since that changes
//      what a remote copy holds; they are classified as changed files themselves (usually there are none). A commit
//      (`head`) has no untracked files: there a .gitignore reaches nothing.
//   4. the workspace list npm reads (inputs.ts NPM): it changed when a workspace's package.json was added or removed, no
//      longer parses, or names the workspace differently. Reach under the key NPM: `{ all }` when it changed,
//      `{ dirs: [] }` when it did not. Workspaces added to the root package.json leave it unchanged for the other
//      suites when package-lock.json registers each of them by rule 2 (its own entry, a new link): a name that would
//      shadow a package the other workspaces load replaces that package's entry, which rule 2 reaches everything for.
//      The added workspaces themselves are reached through rule 1. A workspace added without that lock file: everything.

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

/** what a root file's change reaches: everything (and why), or these workspace directories */
export type Reach = { all: string } | { dirs: string[] };

const parse = (text: string | null): Record<string, unknown> | null => {
  if (text === null) return null;
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

/** rule 1: the root package.json; `expand` turns workspace entries (globs included) into directories, on the new tree */
export function packageJsonReach(base: string | null, head: string | null, expand: (entries: string[]) => string[]): Reach {
  if (base === null || head === null) return { all: `package.json ${base === null ? 'added' : 'removed'}` };
  const b = parse(base);
  const h = parse(head);
  if (!b || !h) return { all: 'package.json does not parse' };
  const dirs: string[] = [];
  for (const k of new Set([...Object.keys(b), ...Object.keys(h)])) {
    if (isDeepStrictEqual(b[k], h[k]) || k === 'scripts') continue;
    if (k === 'workspaces' && Array.isArray(b[k]) && Array.isArray(h[k])) {
      const was = b[k] as string[];
      const is = h[k] as string[];
      const removed = was.filter(e => !is.includes(e));
      if (removed.length) return { all: `package.json: workspaces removed or renamed (${removed.join(', ')})` };
      dirs.push(...expand(is.filter(e => !was.includes(e))));
      continue;
    }
    return { all: `package.json: ${k} changed` };
  }
  return { dirs };
}

export interface LockEntry {
  resolved?: string;
  link?: boolean;
  workspaces?: string[];
  [k: string]: unknown;
}

/** rule 2: package-lock.json; `dirs` are the workspace directories */
export function lockReach(base: string | null, head: string | null, dirs: string[]): Reach {
  if (base === null || head === null) return { all: `package-lock.json ${base === null ? 'added' : 'removed'}` };
  const b = parse(base);
  const h = parse(head);
  if (!b || !h || typeof b['packages'] !== 'object' || typeof h['packages'] !== 'object') return { all: 'package-lock.json does not parse' };
  for (const k of new Set([...Object.keys(b), ...Object.keys(h)]))
    if (k !== 'packages' && !isDeepStrictEqual(b[k], h[k])) return { all: `package-lock.json: ${k} changed` };
  const bp = b['packages'] as Record<string, LockEntry>;
  const hp = h['packages'] as Record<string, LockEntry>;
  const out = new Set<string>();
  for (const k of new Set([...Object.keys(bp), ...Object.keys(hp)])) {
    if (isDeepStrictEqual(bp[k], hp[k])) continue;
    if (k === '') {
      // the root entry mirrors package.json: its workspace list may grow, nothing else may change
      const { workspaces: bw = [], ...brest } = bp[''] ?? {};
      const { workspaces: hw = [], ...hrest } = hp[''] ?? {};
      if (!isDeepStrictEqual(brest, hrest) || bw.some(w => !hw.includes(w))) return { all: "package-lock.json: the root entry changed beyond its workspace list" };
      continue;
    }
    if (dirs.includes(k)) {
      out.add(k);
      continue;
    }
    const link = [bp[k], hp[k]].find(e => e?.link);
    if (link && typeof link.resolved === 'string' && dirs.includes(link.resolved) && [bp[k], hp[k]].every(e => !e || (e.link && e.resolved === link.resolved))) {
      out.add(link.resolved);
      continue;
    }
    return { all: `package-lock.json: ${k} changed (not a workspace's own entry or link)` };
  }
  return { dirs: [...out].sort() };
}

const git = (repo: string, args: string[], input?: string): string =>
  execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 1 << 28 });

/** the paths ignored by these .gitignore files (path → content), among `paths` (a trailing / marks a directory) */
function ignoredBy(gitignores: Map<string, string>, paths: string[]): Set<string> {
  const t = mkdtempSync(join(tmpdir(), 'ctk-gate-ignore-'));
  try {
    git(t, ['init', '-q']);
    for (const [p, text] of gitignores) {
      mkdirSync(dirname(join(t, p)), { recursive: true });
      writeFileSync(join(t, p), text);
    }
    // the paths themselves, so that directory-only patterns see directories; and every leading directory, since a path
    // inside an ignored directory is ignored with it
    const all = new Set<string>();
    for (const p of paths) {
      const clean = p.replace(/\/$/, '');
      if (p.endsWith('/')) mkdirSync(join(t, clean), { recursive: true });
      else {
        mkdirSync(dirname(join(t, clean)), { recursive: true });
        writeFileSync(join(t, clean), '');
      }
      const parts = clean.split('/');
      for (let i = 1; i <= parts.length; i++) all.add(parts.slice(0, i).join('/'));
    }
    let out = '';
    try {
      out = git(t, ['-c', 'core.excludesFile=/dev/null', 'check-ignore', '--stdin', '-z'], [...all].join('\0'));
    } catch (e) {
      if ((e as { status?: number }).status !== 1) throw e; // 1: nothing ignored
      out = (e as { stdout?: string }).stdout ?? '';
    }
    const ignored = new Set(out.split('\0').filter(Boolean));
    return new Set(
      paths.filter(p => {
        const parts = p.replace(/\/$/, '').split('/');
        return parts.some((_, i) => ignored.has(parts.slice(0, i + 1).join('/')));
      }),
    );
  } finally {
    rmSync(t, { recursive: true, force: true });
  }
}

/** rule 3: the untracked paths whose ignore status differs between the .gitignore files of `base` and the worktree's */
export function ignoreChanges(repo: string, base: string): string[] {
  const isIgnoreFile = (p: string) => p === '.gitignore' || p.endsWith('/.gitignore');
  const before = new Map(
    git(repo, ['ls-tree', '-r', '-z', '--name-only', base])
      .split('\0')
      .filter(isIgnoreFile)
      .map(p => [p, git(repo, ['show', `${base}:${p}`])] as const),
  );
  const after = new Map(
    git(repo, ['ls-files', '-z', '-c', '-o', '--exclude-standard'])
      .split('\0')
      .filter(isIgnoreFile)
      .flatMap(p => {
        try {
          return [[p, readFileSync(join(repo, p), 'utf8')] as const];
        } catch {
          return []; // deleted
        }
      }),
  );
  // every untracked path, a wholly untracked directory as one entry; a directory neither version ignores is looked into
  let paths = git(repo, ['ls-files', '-z', '-o', '--directory']).split('\0').filter(Boolean);
  const differ: string[] = [];
  for (let round = 0; round < 2 && paths.length; round++) {
    const b = ignoredBy(before, paths);
    const a = ignoredBy(after, paths);
    const open: string[] = [];
    for (const p of paths) {
      if (b.has(p) !== a.has(p)) differ.push(p);
      else if (!b.has(p) && p.endsWith('/')) open.push(p);
    }
    paths = open.length ? git(repo, ['ls-files', '-z', '-o', '--', ...open]).split('\0').filter(Boolean) : [];
  }
  return differ.sort();
}

/** rule 4: whether the workspace list changed, from the changed workspace package.json files (`dir/package.json`, old
 * and new text), the root package.json's reach and package-lock.json's */
export function workspaceListReach(changed: { dir: string; base: string | null; head: string | null }[], root: Reach | undefined, lock?: Reach): Reach {
  const added = root && 'dirs' in root ? root.dirs : [];
  if (added.length && (!lock || 'all' in lock || added.some(d => !lock.dirs.includes(d))))
    return { all: `package.json: workspaces added (${added.join(', ')}), and package-lock.json does not register each of them alone` };
  for (const c of changed) {
    const b = parse(c.base);
    const h = parse(c.head);
    if (c.base === null && h && added.includes(c.dir)) continue; // an added workspace's own package.json
    if (!b || !h) return { all: `${c.dir}/package.json ${c.base === null ? 'added' : c.head === null ? 'removed' : 'does not parse'}` };
    if (b['name'] !== h['name']) return { all: `${c.dir}/package.json: the workspace is named ${String(h['name'])}, not ${String(b['name'])}` };
  }
  return { dirs: [] };
}

/** what the changed root files among `files` reach, and the paths whose ignore status changed (to classify as changes);
 * the new side is the worktree, or the commit `head`. The key `npm:workspaces` (inputs.ts NPM) says whether the
 * workspace list changed (rule 4) */
export function rootReach(
  repo: string,
  base: string,
  files: string[],
  dirs: string[],
  expand: (entries: string[]) => string[],
  head?: string,
): { reach: Map<string, Reach>; extra: string[] } {
  const showAt = (rev: string, p: string): string | null => {
    try {
      return git(repo, ['show', `${rev}:${p}`]);
    } catch {
      return null;
    }
  };
  const show = (p: string) => showAt(base, p);
  const read = (p: string): string | null => {
    if (head) return showAt(head, p);
    try {
      return readFileSync(join(repo, p), 'utf8');
    } catch {
      return null;
    }
  };
  const reach = new Map<string, Reach>();
  let extra: string[] = [];
  if (files.includes('package.json')) reach.set('package.json', packageJsonReach(show('package.json'), read('package.json'), expand));
  if (files.includes('package-lock.json')) reach.set('package-lock.json', lockReach(show('package-lock.json'), read('package-lock.json'), dirs));
  const pkgs = files.filter(f => dirs.includes(f.slice(0, -'/package.json'.length)) && f.endsWith('/package.json'));
  reach.set('npm:workspaces', workspaceListReach(pkgs.map(f => ({ dir: f.slice(0, -'/package.json'.length), base: show(f), head: read(f) })), reach.get('package.json'), reach.get('package-lock.json')));
  const ignores = files.filter(f => f === '.gitignore' || f.endsWith('/.gitignore'));
  if (ignores.length) {
    if (!head) extra = ignoreChanges(repo, base);
    for (const f of ignores) reach.set(f, { dirs: [] });
  }
  return { reach, extra };
}
