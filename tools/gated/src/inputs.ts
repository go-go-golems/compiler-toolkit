// inputs.ts — the fingerprint of a family's inputs on a tree (design §5: each demand carries it).
//
// A family's inputs are the workspaces of its closure (catalogue.ts) and everything outside the workspaces that a
// change to would reach every suite (select.ts: the root package.json and lockfile, tools/uu, .gitignore …): the
// fingerprint hashes git's object ids of those files on the tree. Two trees that differ only in files outside a
// family's inputs give it the same fingerprint. Ticket folders (ttmp/) and Markdown outside the workspaces are left
// out, as select.ts leaves them out of a change's reach.
//
// Until inputs are declared and enforced (phase 6), the scheduler keys evidence by tree (design §4.3); the fingerprint
// is computed already so that the planner's output has its final shape, and so that `integrate` can say which items
// the parts' trees would prove.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { treeInfo } from '../../gate/cache.ts';
import type { Catalogue, Family } from './catalogue.ts';

const git = (repo: string, args: string[]): string => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });

/** the git tree of a revision, or of the worktree with its uncommitted and untracked files (rev null) */
export function treeOf(repo: string, rev: string | null): string {
  return rev ? git(repo, ['rev-parse', `${rev}^{tree}`]).trim() : treeInfo(repo).hash;
}

/** a function from a family to its fingerprint on the tree `tree` */
export function fingerprinter(repo: string, tree: string, cat: Catalogue): (f: Pick<Family, 'workspaces'>) => string {
  const dirs = cat.workspaces.map(w => w.dir).sort((a, b) => b.length - a.length);
  const parts = new Map<string, ReturnType<typeof createHash>>();
  const part = (k: string) => parts.get(k) ?? parts.set(k, createHash('sha256')).get(k)!;
  for (const e of git(repo, ['ls-tree', '-r', '-z', '--full-tree', tree]).split('\0')) {
    if (!e) continue;
    const tab = e.indexOf('\t');
    const path = e.slice(tab + 1);
    const id = e.slice(0, tab);
    const ws = dirs.find(d => path.startsWith(`${d}/`));
    if (!ws && (path.startsWith('ttmp/') || path.endsWith('.md'))) continue;
    part(ws ?? '').update(`${path}\0${id}\0`);
  }
  const digest = new Map([...parts].map(([k, h]) => [k, h.digest('hex')]));
  const memo = new Map<string, string>();
  return f => {
    const closure = cat.closure(f);
    const k = closure.join(',');
    if (!memo.has(k)) {
      const h = createHash('sha256').update('ctk-inputs/1\0').update(`outside:${digest.get('') ?? ''}\0`);
      for (const d of closure) h.update(`${d}:${digest.get(d) ?? ''}\0`);
      memo.set(k, h.digest('hex').slice(0, 16));
    }
    return memo.get(k)!;
  };
}
