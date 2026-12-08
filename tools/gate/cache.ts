// cache.ts — the tree a request tests, as git sees it. The hash is the git tree of the worktree with its uncommitted
// and untracked files (not the ignored ones): `git add -A` into a temporary copy of the index, then `git write-tree`.
// The worktree's own index is not touched. The same file list is what the upload to a host receives (src/deploy.ts),
// so the hash names exactly what ran; `treeIndex` gives each file's git object id, which fingerprints read (inputs.ts).

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdtempSync, rmSync, statSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const git = (repo: string, args: string[], env?: NodeJS.ProcessEnv): string =>
  execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: env ?? process.env, maxBuffer: 1 << 28 });

/** whether `repo` is a git worktree */
export function isGit(repo: string): boolean {
  try {
    return git(repo, ['rev-parse', '--is-inside-work-tree']).trim() === 'true';
  } catch {
    return false;
  }
}

export interface TreeInfo {
  /** the tree's hash, uncommitted and untracked files included */
  hash: string;
  /** HEAD's commit (short) */
  head: string;
  /** whether the tree differs from HEAD's */
  dirty: boolean;
}

/** the hash of the worktree's tree, as `git add -A` would stage it */
export function treeInfo(repo: string): TreeInfo {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-gate-index-'));
  try {
    const index = join(dir, 'index');
    const real = resolve(repo, git(repo, ['rev-parse', '--git-path', 'index']).trim());
    // start from the real index: its stat information makes `add -A` fast. The copy keeps the real index's time
    // (rounded down to the second, never later): git compares by content every entry not older than its index, which
    // a same-size edit in the tick git recorded the file in would otherwise pass (racy-git.txt). A copy dated now would
    // make no entry that old, and the hash would miss such an edit (CTK-035)
    if (existsSync(real)) {
      const t = Math.floor(statSync(real).mtimeMs / 1000);
      copyFileSync(real, index);
      utimesSync(index, t, t);
    }
    const env = { ...process.env, GIT_INDEX_FILE: index };
    git(repo, ['add', '-A'], env);
    const hash = git(repo, ['write-tree'], env).trim();
    const headTree = git(repo, ['rev-parse', 'HEAD^{tree}']).trim();
    return { hash, head: git(repo, ['rev-parse', '--short', 'HEAD']).trim(), dirty: hash !== headTree };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** the files of the tree (tracked and untracked, not ignored; deleted ones left out), relative to `repo` */
export function treeFiles(repo: string): string[] {
  return git(repo, ['ls-files', '-z', '-c', '-o', '--exclude-standard', '--deduplicate'])
    .split('\0')
    .filter(f => {
      if (!f) return false;
      try {
        lstatSync(join(repo, f));
        return true;
      } catch {
        return false;
      }
    });
}

/** the files of a git tree (`treeInfo().hash`, or a commit's tree) and their object ids, the configuration's inert
 * directories left out (no suite reads them, refs.ts): what a fingerprint hashes (inputs.ts) */
export function treeIndex(repo: string, tree: string, inert: string[] = []): Map<string, string> {
  const out = new Map<string, string>();
  for (const e of git(repo, ['ls-tree', '-r', '-z', '--full-tree', tree]).split('\0')) {
    if (!e) continue;
    const tab = e.indexOf('\t');
    const path = e.slice(tab + 1);
    if (!inert.some(d => path.startsWith(d))) out.set(path, e.slice(e.lastIndexOf(' ', tab) + 1, tab));
  }
  return out;
}
