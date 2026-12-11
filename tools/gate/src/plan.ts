// plan.ts — the planner (CTK-029 design §5): an event and a change become the demands the event requires. How much is
// tested when is the repository's event table (.gate.d/, `g.event`); this file applies it. It runs as a library,
// without a server:
//
//   npm run gate -- plan EVENT [options]
//
//   EVENT            test, checkpoint, pr, integrate, timing, sweep, campaign
//   --base REV       what the change is measured against (default origin/main, from its merge base)
//   --head REV       plan for this commit instead of the worktree (its uncommitted and untracked files included)
//   --changed f,g    the changed files instead of git's
//   --engines a,b    also the suites on these slow engines (interp, rv32emu): native only by default
//   --suites p,q     only these suites of the plan (names, prefixes up to a slash, or globs); a suite named exactly
//                    is taken even when it runs only on request (a slow engine's, an opt-in one)
//   --also p,q       these suites too, by exact name, required, beside what the event takes (filters nothing; whether
//                    or not they run on request or a row takes them); refused at pr and integrate (CTK-033 C4)
//   --parts r,s      integrate: the parts' trees (their merge commits or branch heads)
//   --campaigned r,s integrate: the parts that ran their Csmith campaign on their final tree
//   --seeds N        a campaign's items (Csmith's seeds; default: the table's)
//   --arch A         only the demands of this architecture (x64, arm64): a narrowed plan, as --suites narrows it; at
//                    timing the timed run's architecture (default x64); refused at pr and integrate (CTK-044)
//   --toolchains F   the hosts' toolchain versions by architecture (JSON: {"x64": {"node": "v24…", "cc": …}, …}): the
//                    fingerprints' toolchain part; without it they end in `?` (not comparable across trees)
//   --json           print the requests as JSON (gated's RequestSpec) instead of the table
//
// It prints the .gate.d/ files it loaded, then what it would submit: one request for the event, and one `campaign`
// request for each campaign the table asks for (one whose workspaces the change reaches, once at `pr`). Nothing runs.
// At `pr` and `integrate` a configuration with a worktree's `.local` file is refused: a pull request's gate is the
// tracked configuration.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { isGit } from '../cache.ts';
import { itemsOf } from '../config.ts';
import type { Config } from '../config.ts';
import type { ToolVersions } from '../inputs.ts';
import { CONFIG_DIR, describeConfig, findRoot, loadConfig, parseName } from '../load.ts';
import type { Reach } from '../roots.ts';
import { affected as affectedBy, changeAgainst, matches, reachOf } from '../select.ts';
import type { Affected } from '../select.ts';
import { EVENTS } from '../types.ts';
import type { Event, EventPolicy, Take } from '../types.ts';
import { catalogueOf, MIN } from './catalogue.ts';
import type { Catalogue, Family } from './catalogue.ts';
import { hostSpec } from './deploy.ts';
import { fingerprinter, treeOf } from './inputs.ts';
import { REUSE } from './policy.ts';
import { about } from './render.ts';
import { Scheduler, TIMING_HOST } from './scheduler.ts';
import type { Arch, Demand, EventClass, ForecastResult, RequestSpec, Strength } from './types.ts';

/** what a change touches: select.ts's reading of the changed files, against which each family's declared inputs are
 * matched (a family is reached when it reads a changed file, its own when that file is in its own workspace) */
export interface Change {
  affected: Affected;
  /** workspaces with a changed file (not Markdown) */
  own: Set<string>;
  /** the configuration's changed files: a numbered .gate.d/ file reaches the families it declared; any other file
   * there (a helper the scripts import) reaches every family */
  config: { files: Set<string>; all: boolean };
}

export interface Choice {
  family: Family;
  strength: Strength;
  why: string;
  /** the event row that took it (`own`: the tests of a workspace the change edits); absent: added with --also */
  when?: Take['when'];
}

export interface PartPlan {
  name: string;
  /** the part's fingerprint of a family (null: unknown) */
  inputs: ((f: Family, arch: Arch) => string) | null;
  campaigned: boolean;
}

export interface PlanOptions {
  event: Event;
  cat: Catalogue;
  change: Change;
  /** a family's fingerprint on the request's tree, on an architecture */
  inputs: (f: Family, arch: Arch) => string;
  tree: string;
  requester?: string;
  task?: string;
  engines?: string[];
  /** only these suites (names, prefixes up to a slash, or globs; a family's name matches too); one named exactly
   * (no `*`) is taken even when it runs only on request */
  suites?: string[];
  /** these suites too (exact names), required, beside what the event takes: nothing is filtered, and they are taken
   * whether or not they run on request and whether or not a row takes them. Refused at pr and integrate */
  also?: string[];
  parts?: PartPlan[];
  seeds?: number;
  /** only the demands of this architecture (CTK-044): the suites of other architectures are left out; at `timing`, the
   * timed run's architecture (default x64). Refused at pr and integrate */
  arch?: Arch;
  /** instead of the configuration's event table */
  table?: Partial<Record<Event, EventPolicy>>;
}

export interface Plan {
  event: Event;
  tree: string;
  change: Change;
  picks: Choice[];
  requests: RequestSpec[];
  /** suites left out because they run only on request */
  onRequest: string[];
  /** how to ask for them: the engines of those left out for their engine (`--engines`), and the suites that run only
   * when named (`optIn`: their exact name in `--suites`) */
  askFor: { engines: string[]; named: string[] };
  /** integrate: per demand of the first request (by index), the parts whose tree has the same inputs */
  fromParts: Map<number, string[]>;
  notes: string[];
  /** per request, how long it would take on the configuration's hosts, idle, nothing proven, at the configured times
   * (idleForecast; planTree fills it, CTK-035) */
  expected?: ForecastResult[];
}

/** how long a request would take on the configuration's hosts if they were idle, with nothing proven and the configured
 * times (CTK-035, design-doc/01 §6.3): a fresh scheduler with the server's hosts (every host when there is no server),
 * which have the data the request needs, runs it forward. The server's own forecast (the queue, evidence, measured
 * times) comes with the submission */
export function idleForecast(config: Pick<Config, 'hosts' | 'server'>, spec: RequestSpec): ForecastResult {
  const names = config.server ? [...new Set([config.server.host, ...config.server.hosts])] : Object.keys(config.hosts);
  const data = [...new Set(spec.demands.flatMap(d => d.needs ?? []).filter(n => n.startsWith('data:')))];
  const hosts = names.flatMap(n => (config.hosts[n] ? [{ ...hostSpec(config.hosts[n]!), data }] : []));
  return new Scheduler(hosts, REUSE).forecastSpec(spec, 0);
}

/** the families a full run takes by default: every suite of the full tier on its default engines */
export const defaultFamilies = (cat: Catalogue): Family[] => cat.families.filter(f => f.suite && f.tiers.includes('full') && !f.onRequest);

/** the planner's core: no git, no files; the change and the fingerprints are given */
export function plan(o: PlanOptions): Plan {
  const cat = o.cat;
  const p = (o.table ?? cat.config.events)[o.event];
  if (!p) throw new Error(`no event ${o.event} in the configuration (${Object.keys(o.table ?? cat.config.events).join(', ') || 'none'}; .gate.d/, g.event)`);
  // a pull request's gate is the tracked configuration: a worktree's own scripts never decide it
  const local = cat.config.files.filter(f => f.local);
  if ((o.event === 'pr' || o.event === 'integrate') && local.length)
    throw new Error(`${o.event}: the configuration loads ${local.map(f => `${CONFIG_DIR}/${f.name}`).join(', ')}, a worktree's own; a pull request's gate is the tracked configuration (npm run gate -- unlink, or move the file into ${CONFIG_DIR}/ as a regular numbered file)`);
  const also = o.also ?? [];
  if (also.length && (o.event === 'pr' || o.event === 'integrate')) throw new Error(`--also: ${o.event}'s plan is the tracked event table; a suite main should run at ${o.event} joins it (g.join('${o.event}', row) in .gate.d/), and a suite of your own runs with test --also or checkpoint --also`);
  for (const n of also) if (!cat.ofSuite(n)) throw new Error(`--also ${n}: no such suite (an exact name: npm run gate -- config --json lists them)`);
  // --arch narrows an event's plan to one architecture (CTK-044); a pull request's verdict is on every architecture
  if (o.arch && (o.event === 'pr' || o.event === 'integrate')) throw new Error(`--arch: ${o.event} is a verdict on every architecture the change reaches; narrow a test or a checkpoint instead`);
  const onArch = (a: Arch) => o.event === 'timing' || !o.arch || a === o.arch;
  const engines = o.engines ?? [];
  const only = o.suites ?? [];
  // `--suites` keeps what it matches; a suite named exactly is asked for, as `--engines` asks for an engine's
  const named = new Set(only.filter(x => !x.includes('*')));
  const kept = (f: Family) => !only.length || only.some(pat => matches(f.suite?.name ?? f.name, pat) || matches(f.name, pat));
  const c = o.change;
  // a family a changed .gate.d/ file declared, or one a `.local` file of this worktree touched, is reached: its
  // definition is not main's
  const localFiles = new Set(local.map(f => f.name));
  const configured = (f: Family) => c.config.all || (f.origin?.files ?? []).some(x => c.config.files.has(x) || localFiles.has(x));
  const own = (f: Family) => reachOf(c.affected, f.inputs).own;
  const reached = (f: Family) => reachOf(c.affected, f.inputs).reached || configured(f);
  const holds = { own, reached, rest: (f: Family) => !reached(f) };
  // a row g.join added names its file in the reason it gives (config.joins holds the same row objects)
  const joinedBy = new Map((o.table ? [] : (cat.config.joins ?? [])).map(j => [j.take, j.file]));
  const picks: Choice[] = [];
  const onRequest: string[] = [];
  const askFor = { engines: new Set<string>(), named: new Set<string>() };
  for (const f of cat.families) {
    const s = f.suite;
    if (!s) continue;
    if (p.tier && !s.tiers.includes(p.tier)) continue;
    const take = p.take.find(t => t.suites.some(pat => matches(s.name, pat)) && holds[t.when](f));
    if (!take) continue;
    // on request: a slow engine's suite with `--engines`, an opt-in one (`optIn`) only by its exact name in --suites
    if (f.onRequest && !named.has(s.name) && !(!s.optIn && f.engine && engines.includes(f.engine))) {
      if (kept(f)) {
        onRequest.push(s.name);
        if (!s.optIn && s.engine) askFor.engines.add(s.engine);
        else askFor.named.add(s.name);
      }
      continue;
    }
    const by = joinedBy.get(take);
    picks.push({ family: f, strength: take.strength, why: by ? `${take.why} (g.join in ${by})` : take.why, when: take.when });
  }
  // an event that may not take every suite: neither its table (checked here, before --suites narrows it) nor its final
  // selection with --also's additions (checked below) may select them all
  const everything = (xs: Choice[]): boolean => {
    const all = defaultFamilies(cat);
    const taken = new Set(xs.map(x => x.family));
    return !p.mayTakeEverything && all.length > 0 && all.every(f => taken.has(f));
  };
  if (everything(picks)) throw new Error(`policy: ${o.event} selects every suite, which only pr and above may (.gate.d/, the event table)`);
  const notes: string[] = [];
  const selected = only.length ? picks.filter(x => kept(x.family)) : picks;
  // --also: added after the selection, so --suites never filters them out
  for (const n of also) {
    const f = cat.ofSuite(n)!;
    if (selected.some(x => x.family === f)) notes.push(`--also ${n}: ${o.event} takes it already`);
    else selected.push({ family: f, strength: 'required', why: 'asked for with --also' });
  }
  if (also.length && everything(selected)) throw new Error(`policy: ${o.event} with --also selects every suite, which only pr and above may: ask for fewer, or send pr`);
  // what --suites removed of the event's `own` rows, the tests of the workspaces the change edits: named, so that
  // narrowing to one suite never silently drops them (CTK-035). A warning: the plan stays as asked
  if (only.length) {
    const left = [...new Set(picks.filter(x => x.when === 'own' && !selected.some(y => y.family === x.family)).map(x => x.family.suite?.name ?? x.family.name))].sort();
    if (left.length) notes.push(`--suites leaves out ${left.slice(0, 6).join(', ')}${left.length > 6 ? `, and ${left.length - 6} more` : ''}: the tests of what you changed; add them, or use --also`);
  }
  for (const n of named) if (cat.ofSuite(n) && !selected.some(x => x.family.suite?.name === n)) notes.push(`${n}: named in --suites, but ${o.event} does not take it for this change (the event table)`);
  if (o.arch && o.event !== 'timing') {
    const away = [...new Set(selected.flatMap(x => x.family.archs.filter(a => a !== o.arch).map(a => `${x.family.suite?.name ?? x.family.name} @${a}`)))];
    if (away.length) notes.push(`--arch ${o.arch} leaves out ${away.slice(0, 6).join(', ')}${away.length > 6 ? `, and ${away.length - 6} more` : ''}`);
  }
  const requester = o.requester ?? 'agent';
  const task = o.task ?? o.event;
  const demands: Demand[] = [];
  const fromParts = new Map<number, string[]>();
  for (const x of selected)
    for (const arch of x.family.archs.filter(onArch)) {
      const inputs = o.inputs(x.family, arch);
      // a fingerprint that misses a part (`?`) says nothing about another tree
      const same = inputs.endsWith('?') ? [] : (o.parts ?? []).filter(pt => pt.inputs && pt.inputs(x.family, arch) === inputs).map(pt => pt.name);
      if (o.event === 'integrate' && same.length) fromParts.set(demands.length, same);
      demands.push({ ...cat.demand(x.family, arch, { inputs, strength: x.strength, ...(p.preemptible ? { preemptible: true } : {}), ...(p.maxItems ? { maxItems: p.maxItems } : {}) }), why: x.why });
    }
  if (p.timing) {
    const timings = cat.timings();
    if (timings.length !== 1) throw new Error(`${o.event}: a timed run needs one timing family (g.timing), and the configuration has ${timings.length}`);
    const f = timings[0]!;
    const arch = o.arch ?? 'x64';
    const inputs = o.inputs(f, arch);
    const b = f.timing!.build;
    const why = `${o.event} is a timed run (the timing family, g.timing)`;
    // CTK-043: the build once, on the gate's cores of a host with timing slots; then one measure job per item (the
    // client lists them), each on a timing slot after the build
    if (kept(f) && b) {
      const total = b.minutes * MIN;
      const fixedMs = Math.min(total * 0.15, 8_000);
      // the family's run (where the gate is in the tree): the executor runs no job without one
      const run = cat.run(f);
      demands.push({ family: `${f.name}:build`, variant: f.variant, arch, items: ['build'], inputs, strength: 'required', cores: b.jobs, fixedMs, perItemMs: total - fixedMs, timeoutMs: b.timeout * MIN, needs: [TIMING_HOST], label: 'build', ...(run ? { run } : {}), why: `${why}: its build` });
    }
    if (kept(f)) demands.push({ ...cat.demand(f, arch, { inputs, maxItems: 1, ...(b ? { after: ['build'] } : {}) }), why });
  }
  const requests: RequestSpec[] = [];
  if (demands.length || p.campaigns !== 'all') {
    const recommended = demands.some(d => d.strength === 'recommended');
    // an integrate of n parts stands for n pull requests among equal ranks (design §7 phase 4, the combined-pr scenario)
    const weight = o.event === 'integrate' && (o.parts ?? []).length > 1 ? (o.parts ?? []).length : undefined;
    requests.push({ requester, task, event: o.event as EventClass, tree: o.tree, demands, ...(recommended && p.budgetMin ? { budgetMs: p.budgetMin * MIN } : {}), ...(weight ? { weight } : {}) });
  }
  // the campaigns: each once, on this tree, as a request of its own (it is not a verdict's wait), when the change
  // reaches its workspaces (at `pr`), unless every part ran its own (at `integrate`); every one at `campaign`
  const partsRan = (o.parts ?? []).length > 0 && (o.parts ?? []).every(pt => pt.campaigned);
  for (const f of cat.campaigns()) {
    const hit = reached(f);
    const want = p.campaigns === 'all' || ((p.campaigns === 'once' || (p.campaigns === 'unless-parts' && !partsRan)) && hit);
    if (p.campaigns === 'unless-parts' && partsRan && hit) notes.push(`${f.name}: none extra, every part ran its campaign on its final tree`);
    if ((p.campaigns === 'once' || p.campaigns === 'unless-parts') && !hit) notes.push(`${f.name}: not needed, the change does not reach it (${f.workspaces.join(', ')})`);
    if (!want || !kept(f) || !f.archs.some(onArch)) continue;
    const decl = f.campaign!;
    const n = o.seeds ?? p.campaignItems;
    requests.push({
      requester,
      task: `${task}/${f.name}`,
      event: 'campaign',
      tree: o.tree,
      demands: f.archs.filter(onArch).map(arch => ({
        ...cat.demand(f, arch, { inputs: o.inputs(f, arch), items: itemsOf(decl.items, n), preemptible: true, ...(decl.maxItems ? { maxItems: decl.maxItems } : {}) }),
        why: p.campaigns === 'all' ? `${o.event} runs every campaign` : `a campaign the change reaches (${f.workspaces.join(', ')}), once at ${o.event}`,
      })),
    });
  }
  return { event: o.event, tree: o.tree, change: c, picks: selected, requests, onRequest, askFor: { engines: [...askFor.engines].sort(), named: [...askFor.named].sort() }, fromParts, notes };
}

// ------------------------------------------------------------------ the repository

/** what a list of changed files touches; `roots`: what the root files among them reach (roots.ts) */
export function changeOf(cat: Catalogue, files: string[], roots: Map<string, Reach> = new Map()): Change {
  const a = affectedBy(cat.workspaces, files, roots, cat.config.inert);
  const conf = files.filter(f => f.startsWith(`${CONFIG_DIR}/`)).map(f => f.slice(CONFIG_DIR.length + 1));
  return { affected: a, own: a.direct, config: { files: new Set(conf.filter(f => parseName(f))), all: conf.some(f => !parseName(f)) } };
}

const git = (repo: string, args: string[]): string => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });

/** files that differ between `base` (from its merge base) and the commit `head` */
export function changedBetween(repo: string, base: string, head: string): string[] {
  const mb = git(repo, ['merge-base', base, head]).trim();
  return git(repo, ['diff', '--name-only', '-z', mb, head]).split('\0').filter(Boolean).sort();
}

export interface TreePlanOptions {
  event: Event;
  /** the repository's configuration (load.ts loadConfig): its root is the repository */
  config: Config;
  base?: string;
  /** a commit; default: the worktree */
  head?: string;
  changed?: string[];
  engines?: string[];
  /** only these suites; one named exactly is taken even when it runs only on request (PlanOptions.suites) */
  suites?: string[];
  /** these suites too (PlanOptions.also) */
  also?: string[];
  parts?: string[];
  campaigned?: string[];
  seeds?: number;
  arch?: Arch;
  requester?: string;
  task?: string;
  /** the hosts' toolchain versions by architecture: the fingerprints' toolchain part (absent: `?` fingerprints) */
  toolchains?: Partial<Record<Arch, ToolVersions>>;
  /** the jobs' environment on the hosts of each architecture (default: the server's hosts', src/inputs.ts) */
  env?: Partial<Record<Arch, Record<string, string>[]>>;
}

/** the plan for a tree of the repository */
export function planTree(o: TreePlanOptions): Plan & { base: string } {
  const repo = o.config.root;
  const cat = catalogueOf(o.config);
  const base = o.base ?? 'origin/main';
  // outside a git checkout (a gate's copy) the changed files must be given, and there are no fingerprints
  const git = isGit(repo);
  if (!git && (!o.changed || o.head || o.parts?.length)) throw new Error('not a git checkout: give the changed files (--changed), and no --head or --parts');
  const ch = changeAgainst(repo, { base, ...(o.head ? { head: o.head } : {}), ...(o.changed ? { changed: o.changed } : {}), git });
  const tree = git ? treeOf(repo, o.head ?? null) : 'no-git';
  const fp = { ...(o.toolchains ? { toolchains: o.toolchains } : {}), ...(o.env ? { env: o.env } : {}) };
  const inputs = git ? fingerprinter(cat, tree, fp) : (f: Family) => `no-git:${f.inputs.suite}?`;
  const parts: PartPlan[] = (o.parts ?? []).map(r => ({ name: r, inputs: fingerprinter(cat, treeOf(repo, r), fp), campaigned: (o.campaigned ?? []).includes(r) }));
  for (const r of o.campaigned ?? []) if (!(o.parts ?? []).includes(r)) throw new Error(`--campaigned ${r} is not one of --parts`);
  const pl = {
    ...plan({
      event: o.event,
      change: changeOf(cat, ch.files, ch.roots),
      inputs,
      tree: tree.slice(0, 12),
      requester: o.requester ?? process.env.USER ?? 'agent',
      task: o.task ?? o.head ?? 'worktree',
      ...(o.engines ? { engines: o.engines } : {}),
      ...(o.suites?.length ? { suites: o.suites } : {}),
      ...(o.also?.length ? { also: o.also } : {}),
      parts,
      ...(o.seeds ? { seeds: o.seeds } : {}),
      ...(o.arch ? { arch: o.arch } : {}),
      cat,
    }),
    base,
  };
  return { ...pl, expected: pl.requests.map(r => idleForecast(o.config, r)) };
}

// ------------------------------------------------------------------ text

const minutes = (ms: number): string => (ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${(ms / 60_000).toFixed(1)} min`);

export function render(pl: Plan & { base?: string }, table: Partial<Record<Event, EventPolicy>>): string[] {
  const a = pl.change.affected;
  const list = (s: Set<string>) => [...s].sort().join(', ') || 'none';
  const out = [
    `plan ${pl.event} on tree ${pl.tree}${pl.base ? ` against ${pl.base}` : ''}: ${table[pl.event]?.runs ?? ''}`,
    `  changed: ${list(pl.change.own)}${a.docs.size ? `; documents of ${list(a.docs)}` : ''}${a.outside.length ? `; outside the workspaces ${a.outside.slice(0, 3).join(', ')}${a.outside.length > 3 ? ', …' : ''}` : ''}${a.all ? ': reaches every suite' : ''}`,
    ...a.roots.map(r => `  ${r}`),
  ];
  for (const [i, r] of pl.requests.entries()) {
    const items = r.demands.reduce((n, d) => n + d.items.length, 0);
    const work = r.demands.reduce((n, d) => n + d.cores * (d.fixedMs + d.perItemMs * d.items.length), 0);
    // how long, on idle hosts at the configured times (CTK-035)
    const f = pl.expected?.[i];
    const expected = !f ? '' : 'blocked' in f ? `; no estimate: ${f.blocked}` : `; expected ${about(f.remainingMs)} on idle hosts (configured times)`;
    out.push(`  request ${i + 1}: ${r.event} ${r.task}: ${r.demands.length} demands, ${items} items, about ${(work / MIN).toFixed(0)} core-minutes${expected}${r.budgetMs ? `; recommended work within ${minutes(r.budgetMs)}` : ''}`);
    let why: string | undefined;
    for (const [j, d] of r.demands.entries()) {
      // the event row's reason, once for the demands it chose
      if (d.why && d.why !== why) out.push(`    why: ${(why = d.why)}`);
      const from = i === 0 ? pl.fromParts.get(j) : undefined;
      out.push(`    ${d.strength.padEnd(12)}${`${d.family}${d.variant ? ` ${d.variant}` : ''}`.padEnd(40)}${d.arch.padEnd(7)}${String(d.items.length).padStart(5)} item${d.items.length === 1 ? ' ' : 's'}  ${minutes(d.fixedMs + d.perItemMs * d.items.length).padStart(8)} on ${d.cores}  ${d.inputs}${from ? `  same inputs on ${from.join(', ')}` : ''}`);
    }
  }
  if (!pl.requests.length) out.push('  nothing to run');
  const { engines, named } = pl.askFor;
  if (engines.length) out.push(`  left out for their engine (--engines ${engines.join(',')}): ${pl.onRequest.length - named.length} suites`);
  if (named.length) out.push(`  left out until named (by exact name in --suites): ${named.slice(0, 5).join(', ')}${named.length > 5 ? `, and ${named.length - 5} more` : ''}`);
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
  const config = await loadConfig(findRoot());
  process.stderr.write(`${describeConfig(config).join('\n')}\n`);
  const o: TreePlanOptions = { event, config };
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
    else if (a === '--suites') o.suites = list(v());
    else if (a === '--also') o.also = list(v());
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
  process.stdout.write(json ? `${JSON.stringify(pl.requests, null, 1)}\n` : `${render(pl, config.events).join('\n')}\n`);
  return 0;
}
