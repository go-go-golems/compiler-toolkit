// inputs.ts — the fingerprint of a family's inputs on a tree (design §5: each demand carries it; §6.6: declared inputs).
//
// A family's inputs are its declared inputs, resolved by the catalogue (../inputs.ts): the files of the tree it reads,
// its data by pinned sha256 (the configuration's `g.dataPins`), and the versions of its toolchains on the hosts of its
// architecture. The fingerprint is ../inputs.ts's `fingerprint`. Two trees that differ only in files outside a family's
// inputs give it the same fingerprint. Beyond the declared inputs and the suite's definition, it takes:
//
//   - the harness: the gate's job code in the tree (HARNESS_FILES, where the gate is in the tree);
//   - the jobs' environment on the hosts of the architecture (the configuration's hosts: the server's, by default);
//   - the worktree's `.local` configuration files, when it loads any: a request with an override never shares results
//     with one without it (design-doc/02 §5).
//
// A host's toolchain is known only to whoever runs there (gated's server, which holds its hosts' executors, passes it
// as `toolchains`). Without it, or for data without a pin, the fingerprint ends in `?`: gated keys such a demand by tree
// (scheduler.ts), so evidence is never reused across trees on a guess.

import { execFileSync } from 'node:child_process';
import type { Config } from '../config.ts';
import { treeIndex, treeInfo } from '../cache.ts';
import { fingerprint } from '../inputs.ts';
import type { ToolVersions } from '../inputs.ts';
import type { Catalogue, Family } from './catalogue.ts';
import type { Arch } from './types.ts';

const git = (repo: string, args: string[]): string => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });

/** the git tree of a revision, or of the worktree with its uncommitted and untracked files (rev null) */
export function treeOf(repo: string, rev: string | null): string {
  return rev ? git(repo, ['rev-parse', `${rev}^{tree}`]).trim() : treeInfo(repo).hash;
}

/** the jobs' environment on the hosts of each architecture: those the server schedules on, or else every host */
export function hostEnv(config: Pick<Config, 'hosts' | 'server'>): Partial<Record<Arch, Record<string, string>[]>> {
  const names = config.server ? config.server.hosts : Object.keys(config.hosts);
  const out: Partial<Record<Arch, Record<string, string>[]>> = {};
  for (const n of names) {
    const h = config.hosts[n];
    if (h) (out[h.arch] ??= []).push(h.env);
  }
  return out;
}

export interface FingerprinterOptions {
  /** the versions on the hosts of each architecture (absent: `?` fingerprints) */
  toolchains?: Partial<Record<Arch, ToolVersions>>;
  /** the jobs' environment on the hosts of each architecture (default: hostEnv(config)) */
  env?: Partial<Record<Arch, Record<string, string>[]>>;
}

/** a function from a family and an architecture to its fingerprint on the tree `tree` */
export function fingerprinter(cat: Catalogue, tree: string, o: FingerprinterOptions = {}): (f: Pick<Family, 'inputs'>, arch?: Arch) => string {
  const c = cat.config;
  const index = treeIndex(c.root, tree, c.inert);
  const env = o.env ?? hostEnv(c);
  const memo = new Map<string, string>();
  return (f, arch = 'x64') => {
    const k = `${f.inputs.suite}\0${arch}`;
    if (!memo.has(k)) {
      const extra = [`env ${JSON.stringify((env[arch] ?? []).map(e => Object.entries(e).sort()))}`, ...(c.localHash ? [`local ${c.localHash}`] : [])];
      memo.set(k, fingerprint(f.inputs, index, c.pins, o.toolchains?.[arch] ?? null, { tool: cat.tool, extra }));
    }
    return memo.get(k)!;
  };
}
