// inputs.ts — the fingerprint of a family's inputs on a tree (design §5: each demand carries it; §6.6: declared inputs).
//
// A family's inputs are its suite's declared inputs (tools/gate/inputs.ts): the files of the tree it reads, its data by
// pinned sha256, and the versions of its toolchains on the hosts of its architecture. The fingerprint is
// tools/gate/inputs.ts's `fingerprint`, the one function the gate uses too. Two trees that differ only in files outside a
// family's inputs give it the same fingerprint.
//
// A host's toolchain is known only to whoever runs there (the gate's agents say it in their hello; gated's server, which
// holds its hosts, passes it as `toolchains`). Without it, or for data without a pin, the fingerprint ends in `?`:
// gated keys such a demand by tree (scheduler.ts), so evidence is never reused across trees on a guess.

import { execFileSync } from 'node:child_process';
import { treeIndex, treeInfo } from '../../gate/cache.ts';
import { dataPins, fingerprint } from '../../gate/inputs.ts';
import type { ToolVersions } from '../../gate/inputs.ts';
import type { Family } from './catalogue.ts';
import type { Arch } from './types.ts';

const git = (repo: string, args: string[]): string => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });

/** the git tree of a revision, or of the worktree with its uncommitted and untracked files (rev null) */
export function treeOf(repo: string, rev: string | null): string {
  return rev ? git(repo, ['rev-parse', `${rev}^{tree}`]).trim() : treeInfo(repo).hash;
}

/** a function from a family and an architecture to its fingerprint on the tree `tree`; `toolchains`: the versions on
 * the hosts of each architecture (absent: `?` fingerprints) */
export function fingerprinter(repo: string, tree: string, toolchains: Partial<Record<Arch, ToolVersions>> = {}): (f: Pick<Family, 'inputs'>, arch?: Arch) => string {
  const index = treeIndex(repo, tree);
  const pins = dataPins(repo);
  const memo = new Map<string, string>();
  return (f, arch = 'x64') => {
    const k = `${f.inputs.suite}\0${arch}`;
    if (!memo.has(k)) memo.set(k, fingerprint(f.inputs, index, pins, toolchains[arch] ?? null));
    return memo.get(k)!;
  };
}
