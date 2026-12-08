// plan.ts — the planner (CTK-029 design §5): an event and a change become the demands the event requires. How much is
// tested when is tools/gate/events.ts's table; this file applies it. It runs as a library, without a server:
//
//   npm run gate -- plan EVENT [options]
//
//   EVENT            test, checkpoint, pr, integrate, timing, sweep, campaign
//   --base REV       what the change is measured against (default origin/main, from its merge base)
//   --head REV       plan for this commit instead of the worktree (its uncommitted and untracked files included)
//   --changed f,g    the changed files instead of git's
//   --engines a,b    also the suites on these slow engines (interp, rv32emu): native only by default
//   --parts r,s      integrate: the parts' trees (their merge commits or branch heads)
//   --campaigned r,s integrate: the parts that ran their Csmith campaign on their final tree
//   --seeds N        Csmith's seeds (default: the table's)
//   --arch A         timing: the architecture (default x64)
//   --toolchains F   the hosts' toolchain versions by architecture (JSON: {"x64": {"node": "v24…", "cc": …}, …}): the
//                    fingerprints' toolchain part; without it they end in `?` (not comparable across trees)
//   --json           print the requests as JSON (gated's RequestSpec) instead of the table
//
// It prints what it would submit: one request for the event, and one `campaign` request for Csmith when the table
// asks for it. Nothing runs.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { isGit } from '../../gate/cache.ts';
import type { ToolVersions } from '../../gate/inputs.ts';
import type { Reach } from '../../gate/roots.ts';
import { affected as affectedBy, changeAgainst, matches, reachOf } from '../../gate/select.ts';
import type { Affected } from '../../gate/select.ts';
import { EVENTS, POLICY } from '../../gate/events.ts';
import type { Event, EventPolicy } from '../../gate/events.ts';
import { catalogue, MIN, REPO } from './catalogue.ts';
import type { Catalogue, Family } from './catalogue.ts';
import { fingerprinter, treeOf } from './inputs.ts';
import type { Arch, Demand, EventClass, RequestSpec, Strength } from './types.ts';

/** what a change touches: select.ts's reading of the changed files, against which each family's declared inputs are
 * matched (a family is reached when it reads a changed file, its own when that file is in its own workspace) */
export interface Change {
  affected: Affected;
  /** workspaces with a changed file (not Markdown) */
  own: Set<string>;
}

export interface Choice {
  family: Family;
  strength: Strength;
  why: string;
}

export interface PartPlan {
  name: string;
  /** the part's fingerprint of a family (null: unknown) */
  inputs: ((f: Family, arch: Arch) => string) | null;
  campaigned: boolean;
}

export interface PlanOptions {
  event: Event;
  change: Change;
  /** a family's fingerprint on the request's tree, on an architecture */
  inputs: (f: Family, arch: Arch) => string;
  tree: string;
  requester?: string;
  task?: string;
  engines?: string[];
  parts?: PartPlan[];
  seeds?: number;
  arch?: Arch;
  cat?: Catalogue;
  table?: Record<Event, EventPolicy>;
}

export interface Plan {
  event: Event;
  tree: string;
  change: Change;
  picks: Choice[];
  requests: RequestSpec[];
  /** suites left out for their engine (`--engines`) */
  onRequest: string[];
  /** integrate: per demand of the first request (by index), the parts whose tree has the same inputs */
  fromParts: Map<number, string[]>;
  notes: string[];
}

/** the families a full run takes by default: every suite of the full tier on its default engines */
export const defaultFamilies = (cat: Catalogue): Family[] => cat.families.filter(f => f.suite && f.tiers.includes('full') && !f.onRequest);

const seedsOf = (n: number): string[] => Array.from({ length: n }, (_, i) => `seed${i + 1}`);

/** the planner's core: no git, no files; the change and the fingerprints are given */
export function plan(o: PlanOptions): Plan {
  const cat = o.cat ?? catalogue();
  const p = (o.table ?? POLICY)[o.event];
  if (!p) throw new Error(`no event ${o.event} (${EVENTS.join(', ')})`);
  const engines = o.engines ?? [];
  const c = o.change;
  const own = (f: Family) => reachOf(c.affected, f.inputs).own;
  const reached = (f: Family) => reachOf(c.affected, f.inputs).reached;
  const holds = { own, reached, rest: (f: Family) => !reached(f) };
  const picks: Choice[] = [];
  const onRequest: string[] = [];
  for (const f of cat.families) {
    const s = f.suite;
    if (!s) continue;
    if (p.tier && !s.tiers.includes(p.tier)) continue;
    const take = p.take.find(t => t.suites.some(pat => matches(s.name, pat)) && holds[t.when](f));
    if (!take) continue;
    if (f.onRequest && !(f.engine && engines.includes(f.engine))) {
      onRequest.push(s.name);
      continue;
    }
    picks.push({ family: f, strength: take.strength, why: take.why });
  }
  // a type-check is redundant where the workspace's tests run: they type-check first
  const tested = new Set(picks.filter(x => x.family.name.startsWith('test/')).flatMap(x => x.family.workspaces));
  const chosen = picks.filter(x => !(x.family.name.startsWith('typecheck/') && x.family.workspaces.every(w => tested.has(w))));
  if (!p.mayTakeEverything) {
    const all = defaultFamilies(cat);
    const taken = new Set(chosen.map(x => x.family));
    if (all.every(f => taken.has(f))) throw new Error(`policy: ${o.event} selects every suite, which only pr and above may (tools/gate/events.ts)`);
  }
  const requester = o.requester ?? 'agent';
  const task = o.task ?? o.event;
  const demands: Demand[] = [];
  const fromParts = new Map<number, string[]>();
  for (const x of chosen)
    for (const arch of x.family.archs) {
      const inputs = o.inputs(x.family, arch);
      // a fingerprint that misses a part (`?`) says nothing about another tree
      const same = inputs.endsWith('?') ? [] : (o.parts ?? []).filter(pt => pt.inputs && pt.inputs(x.family, arch) === inputs).map(pt => pt.name);
      if (o.event === 'integrate' && same.length) fromParts.set(demands.length, same);
      demands.push(cat.demand(x.family, arch, { inputs, strength: x.strength, ...(p.preemptible ? { preemptible: true } : {}), ...(p.maxItems ? { maxItems: p.maxItems } : {}) }));
    }
  const notes: string[] = [];
  if (p.timing) {
    const f = cat.family('bench/timed');
    demands.push(cat.demand(f, o.arch ?? 'x64', { inputs: o.inputs(f, o.arch ?? 'x64') }));
  }
  const requests: RequestSpec[] = [];
  if (demands.length || p.csmith !== 'campaign') {
    const recommended = demands.some(d => d.strength === 'recommended');
    // an integrate of n parts stands for n pull requests among equal ranks (design §7 phase 4, the combined-pr scenario)
    const weight = o.event === 'integrate' && (o.parts ?? []).length > 1 ? (o.parts ?? []).length : undefined;
    requests.push({ requester, task, event: o.event as EventClass, tree: o.tree, demands, ...(recommended && p.budgetMin ? { budgetMs: p.budgetMin * MIN } : {}), ...(weight ? { weight } : {}) });
  }
  // Csmith: once, on this tree, as a campaign of its own (it is not a verdict's wait)
  const csmith = cat.family('csmith');
  const cReached = reached(csmith);
  const partsRan = (o.parts ?? []).length > 0 && (o.parts ?? []).every(pt => pt.campaigned);
  const wantCsmith = p.csmith === 'campaign' || ((p.csmith === 'once' || (p.csmith === 'unless-parts' && !partsRan)) && cReached);
  if (p.csmith === 'unless-parts' && partsRan && cReached) notes.push('Csmith: none extra, every part ran its campaign on its final tree');
  if ((p.csmith === 'once' || p.csmith === 'unless-parts') && !cReached) notes.push('Csmith: not needed, the change does not reach the C compiler (apps/c)');
  if (wantCsmith) {
    const n = o.seeds ?? p.seeds ?? 440;
    requests.push({
      requester,
      task: `${task}/csmith`,
      event: 'campaign',
      tree: o.tree,
      demands: [cat.demand(csmith, 'x64', { inputs: o.inputs(csmith, 'x64'), items: seedsOf(n), preemptible: true, maxItems: 50 })],
    });
  }
  return { event: o.event, tree: o.tree, change: c, picks: chosen, requests, onRequest, fromParts, notes };
}

// ------------------------------------------------------------------ the repository

/** what a list of changed files touches; `roots`: what the root files among them reach (roots.ts) */
export function changeOf(cat: Catalogue, files: string[], roots: Map<string, Reach> = new Map()): Change {
  const a = affectedBy(cat.workspaces, files, roots);
  return { affected: a, own: a.direct };
}

const git = (repo: string, args: string[]): string => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });

/** files that differ between `base` (from its merge base) and the commit `head` */
export function changedBetween(repo: string, base: string, head: string): string[] {
  const mb = git(repo, ['merge-base', base, head]).trim();
  return git(repo, ['diff', '--name-only', '-z', mb, head]).split('\0').filter(Boolean).sort();
}

export interface TreePlanOptions {
  event: Event;
  repo?: string;
  base?: string;
  /** a commit; default: the worktree */
  head?: string;
  changed?: string[];
  engines?: string[];
  parts?: string[];
  campaigned?: string[];
  seeds?: number;
  arch?: Arch;
  requester?: string;
  task?: string;
  /** the hosts' toolchain versions by architecture: the fingerprints' toolchain part (absent: `?` fingerprints) */
  toolchains?: Partial<Record<Arch, ToolVersions>>;
}

/** the plan for a tree of the repository */
export function planTree(o: TreePlanOptions): Plan & { base: string } {
  const repo = o.repo ?? REPO;
  const cat = catalogue();
  const base = o.base ?? 'origin/main';
  // outside a git checkout (a gate's copy) the changed files must be given, and there are no fingerprints
  const git = isGit(repo);
  if (!git && (!o.changed || o.head || o.parts?.length)) throw new Error('not a git checkout: give the changed files (--changed), and no --head or --parts');
  const ch = changeAgainst(repo, { base, ...(o.head ? { head: o.head } : {}), ...(o.changed ? { changed: o.changed } : {}), git });
  const tree = git ? treeOf(repo, o.head ?? null) : 'no-git';
  const inputs = git ? fingerprinter(repo, tree, o.toolchains) : (f: Family) => `no-git:${f.inputs.suite}?`;
  const parts: PartPlan[] = (o.parts ?? []).map(r => ({ name: r, inputs: fingerprinter(repo, treeOf(repo, r), o.toolchains), campaigned: (o.campaigned ?? []).includes(r) }));
  for (const r of o.campaigned ?? []) if (!(o.parts ?? []).includes(r)) throw new Error(`--campaigned ${r} is not one of --parts`);
  return {
    ...plan({
      event: o.event,
      change: changeOf(cat, ch.files, ch.roots),
      inputs,
      tree: tree.slice(0, 12),
      requester: o.requester ?? process.env.USER ?? 'agent',
      task: o.task ?? o.head ?? 'worktree',
      ...(o.engines ? { engines: o.engines } : {}),
      parts,
      ...(o.seeds ? { seeds: o.seeds } : {}),
      ...(o.arch ? { arch: o.arch } : {}),
      cat,
    }),
    base,
  };
}

// ------------------------------------------------------------------ text

const minutes = (ms: number): string => (ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${(ms / 60_000).toFixed(1)} min`);

export function render(pl: Plan & { base?: string }): string[] {
  const a = pl.change.affected;
  const list = (s: Set<string>) => [...s].sort().join(', ') || 'none';
  const out = [
    `plan ${pl.event} on tree ${pl.tree}${pl.base ? ` against ${pl.base}` : ''}: ${POLICY[pl.event].runs}`,
    `  changed: ${list(pl.change.own)}${a.docs.size ? `; documents of ${list(a.docs)}` : ''}${a.outside.length ? `; outside the workspaces ${a.outside.slice(0, 3).join(', ')}${a.outside.length > 3 ? ', …' : ''}` : ''}${a.all ? ': reaches every suite' : ''}`,
    ...a.roots.map(r => `  ${r}`),
  ];
  for (const [i, r] of pl.requests.entries()) {
    const items = r.demands.reduce((n, d) => n + d.items.length, 0);
    const work = r.demands.reduce((n, d) => n + d.cores * (d.fixedMs + d.perItemMs * d.items.length), 0);
    out.push(`  request ${i + 1}: ${r.event} ${r.task}: ${r.demands.length} demands, ${items} items, about ${(work / MIN).toFixed(0)} core-minutes${r.budgetMs ? `; recommended work within ${minutes(r.budgetMs)}` : ''}`);
    for (const [j, d] of r.demands.entries()) {
      const from = i === 0 ? pl.fromParts.get(j) : undefined;
      out.push(`    ${d.strength.padEnd(12)}${`${d.family}${d.variant ? ` ${d.variant}` : ''}`.padEnd(40)}${d.arch.padEnd(7)}${String(d.items.length).padStart(5)} item${d.items.length === 1 ? ' ' : 's'}  ${minutes(d.fixedMs + d.perItemMs * d.items.length).padStart(8)} on ${d.cores}  ${d.inputs}${from ? `  same inputs on ${from.join(', ')}` : ''}`);
    }
  }
  if (!pl.requests.length) out.push('  nothing to run');
  if (pl.onRequest.length) out.push(`  left out for their engine (--engines interp,rv32emu): ${pl.onRequest.length} suites`);
  for (const n of pl.notes) out.push(`  ${n}`);
  return out;
}

// ------------------------------------------------------------------ the command

export async function main(argv: string[]): Promise<number> {
  const list = (v: string | undefined) => (v ?? '').split(',').filter(Boolean);
  const event = argv[0] as Event | undefined;
  if (!event || !EVENTS.includes(event)) {
    process.stderr.write(`gate plan: an event first: ${EVENTS.join(', ')}\n`);
    return 2;
  }
  const o: TreePlanOptions = { event };
  let json = false;
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i]!;
    const v = () => {
      const x = argv[++i];
      if (x === undefined) throw new Error(`${a} needs a value`);
      return x;
    };
    if (a === '--base') o.base = v();
    else if (a === '--head') o.head = v();
    else if (a === '--changed') o.changed = list(v());
    else if (a === '--engines') o.engines = list(v());
    else if (a === '--parts') o.parts = list(v());
    else if (a === '--campaigned') o.campaigned = list(v());
    else if (a === '--seeds') o.seeds = Number(v());
    else if (a === '--arch') o.arch = v() as Arch;
    else if (a === '--toolchains') o.toolchains = JSON.parse(readFileSync(v(), 'utf8')) as Partial<Record<Arch, ToolVersions>>;
    else if (a === '--requester') o.requester = v();
    else if (a === '--task') o.task = v();
    else if (a === '--json') json = true;
    else throw new Error(`unknown argument ${a}`);
  }
  const pl = planTree(o);
  process.stdout.write(json ? `${JSON.stringify(pl.requests, null, 1)}\n` : `${render(pl).join('\n')}\n`);
  return 0;
}
