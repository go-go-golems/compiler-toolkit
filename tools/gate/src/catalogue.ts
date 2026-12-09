// catalogue.ts — the check families gated schedules, generated from the repository's configuration (.gate.d/, design
// §6.1 and design-doc/02), so that families, variants, cores, typical minutes and data needs have one source.
//
// One suite is one family on each of its architectures:
//
//   - a suite run on one engine of a corpus or a project (`corpus/torture/native`, `realworld/sqlite/interp`,
//     `libc-test/native`: it has an `engine` and a `prefix`, and its name ends in `/<engine>`) is the family without
//     the engine (`corpus/torture`, `realworld/sqlite`, `libc-test`) and the variant `engine=<engine>`;
//   - any other suite is the family of its own name, variant ''.
//
// A suite's items are its one coarse item (its name) here; the server lists the items of a suite with a lister on a
// host before it submits (remote.ts). An item lister given to the catalogue (the simulation's) replaces that item.
//
// A family's inputs are its suite's declared inputs (inputs.ts, design §6.6), resolved with the configuration's input
// rules: its workspaces or the parts of them it reads, what they depend on, root files, data and toolchains.
//
// The families that are not suites are declared too: campaigns (`g.campaign`: Csmith), timing families (`g.timing`:
// the timed benchmark run) and proposed ones (`g.proposal`: what the design wants and nothing runs yet).

import { relative } from 'node:path';
import type { Config, Origin } from '../config.ts';
import { itemsOf } from '../config.ts';
import { resolve as resolveInputs } from '../inputs.ts';
import type { Resolved } from '../inputs.ts';
import { TOOL_DIR } from '../load.ts';
import { matches } from '../select.ts';
import type { Workspace } from '../select.ts';
import type { Campaign, FamilyDecl, Fetch, Suite, Tier, Timing } from '../types.ts';
import type { Arch, Demand, JobRun, Strength } from './types.ts';

export const MIN = 60_000;

/** a suite's own items, or null: it reports as one item */
export type ItemLister = (suite: Suite) => string[] | null;

export interface Family {
  name: string;
  variant: string;
  /** a suite, a campaign, a timing family or a proposed one */
  kind: 'suite' | 'campaign' | 'timing' | 'proposal';
  /** the suite it is (null: not a suite) */
  suite: Suite | null;
  /** a campaign's or a timing family's declaration */
  campaign?: Campaign;
  timing?: Timing;
  archs: Arch[];
  /** cores a job of it keeps busy (the suite's `jobs`) */
  cores: number;
  /** wall time of all its items on those cores, on the reference host (the suite's `minutes`) */
  minutes: number;
  timeoutMin: number;
  items: string[];
  /** whether `items` came from a lister or its declaration (false: the one coarse item) */
  itemized: boolean;
  /** the workspaces it declares */
  workspaces: string[];
  /** what it reads (inputs.ts): its declaration resolved against the workspaces and the input rules */
  inputs: Resolved;
  /** host data (`data:<name>` under the host's third-party directory: the suite's `data`) and exclusive resources it
   * needs. A suite's `fetch` is not one: the job runs it, on whichever host runs the job (CTK-033 B1) */
  needs: string[];
  engine?: string;
  tiers: Tier[];
  /** runs only when asked for: a slow engine (`--engines`), an opt-in suite, a family that is not a suite */
  onRequest: boolean;
  /** a proposed family: why the design wants it */
  proposed?: string;
  /** not admitted beside a timed run (the suite's `memoryHeavy`) */
  memoryHeavy?: boolean;
  /** the .gate.d/ files that declared it (the last, and every one that touched it) */
  origin?: Origin;
}

export const keyOf = (name: string, variant: string): string => (variant ? `${name}#${variant}` : name);

/** a suite's family and variant (see the header) */
export function familyName(s: Suite): { name: string; variant: string } {
  if (s.engine && s.prefix && s.name.endsWith(`/${s.engine}`)) return { name: s.name.slice(0, -(s.engine.length + 1)), variant: `engine=${s.engine}` };
  return { name: s.name, variant: '' };
}

/** what a suite needs on a host, as the scheduler names it: the data it reads that must be there already (`data`). Its
 * fetches are not needs: a job runs them before the suite, on any host, so data a branch's new fetch makes reaches its
 * first request (CTK-033 B1) */
export const needsOf = (s: Suite): string[] => (s.data ?? []).map(d => `data:${d}`);

/** where the gate is in a repository's tree: the executor runs the tree's own copy of it (hostd.ts) */
export function toolIn(root: string): string {
  const r = relative(root, TOOL_DIR);
  if (r.startsWith('..')) throw new Error(`the gate (${TOOL_DIR}) is not inside the repository (${root}): a job runs the gate of the tree it tests, so it must be in the tree`);
  return r;
}

export interface CatalogueOptions {
  config: Config;
  /** by suite pattern (select.ts `matches`: a name, a prefix up to a slash, or a glob): the simulation's items */
  listers?: Record<string, ItemLister>;
  /** items of families that are not suites, by family key, instead of their own */
  proposedItems?: Record<string, string[]>;
  /** where the gate is in the tree (default: where this copy of it is, when that is inside the repository) */
  tool?: string;
}

export class Catalogue {
  readonly families: Family[];
  readonly workspaces: Workspace[];
  readonly config: Config;
  /** where the gate is in the tree (`tools/gate`), or '' when it is not in it (a catalogue for planning only) */
  readonly tool: string;
  private byKey = new Map<string, Family>();
  private bySuite = new Map<string, Family>();
  private deps = new Map<string, string[]>();

  constructor(o: CatalogueOptions) {
    const c = o.config;
    this.config = c;
    let tool = o.tool ?? '';
    if (o.tool === undefined)
      try {
        tool = toolIn(c.root);
      } catch {
        // a repository the gate is not in (a test's toy repository): its plans, without a job's run
      }
    this.tool = tool;
    const listers = o.listers ?? {};
    this.workspaces = c.workspaces;
    const resolveOpts = { rules: c.inputRules, inert: c.inert };
    const out: Family[] = [];
    const add = (f: Family) => {
      if (this.byKey.has(keyOf(f.name, f.variant))) throw new Error(`two declarations make the family ${keyOf(f.name, f.variant)}`);
      out.push(f);
      this.byKey.set(keyOf(f.name, f.variant), f);
    };
    for (const s of c.suites) {
      const { name, variant } = familyName(s);
      const lister = Object.entries(listers).find(([p]) => matches(s.name, p))?.[1];
      const listed = lister?.(s) ?? null;
      if (listed && !listed.length) throw new Error(`the item lister of ${s.name} listed no items`);
      const origin = c.origin.get(`suite:${s.name}`);
      const f: Family = {
        name,
        variant,
        kind: 'suite',
        suite: s,
        archs: [...s.arch],
        cores: s.jobs,
        minutes: s.minutes,
        timeoutMin: s.timeout,
        items: listed ?? [s.name],
        itemized: !!listed,
        workspaces: [...s.workspaces],
        inputs: resolveInputs(s, this.workspaces, resolveOpts),
        needs: needsOf(s),
        ...(s.engine ? { engine: s.engine } : {}),
        tiers: [...s.tiers],
        onRequest: !!s.optIn || (!!s.engine && c.onRequest.includes(s.engine)),
        ...(s.memoryHeavy ? { memoryHeavy: true } : {}),
        ...(origin ? { origin } : {}),
      };
      add(f);
      this.bySuite.set(s.name, f);
    }
    const other = (kind: 'campaign' | 'timing' | 'proposal', d: FamilyDecl, extra: Partial<Family>) => {
      const variant = d.variant ?? '';
      const items = o.proposedItems?.[keyOf(d.name, variant)];
      const data = (d.needs ?? []).filter(n => n.startsWith('data:')).map(n => n.slice(5));
      const origin = c.origin.get(`${kind}:${d.name}`);
      add({
        name: d.name,
        variant,
        kind,
        suite: null,
        archs: [...d.arch],
        cores: d.jobs,
        minutes: d.minutes,
        timeoutMin: d.timeout,
        items: items ?? itemsOf(d.items),
        itemized: true,
        workspaces: [...d.workspaces],
        // not its command: a campaign's items and a timed run's parameters say what it runs
        inputs: resolveInputs({ name: d.name, workspaces: d.workspaces, data, ...(d.inputs ? { inputs: d.inputs } : {}) }, this.workspaces, resolveOpts),
        needs: [...(d.needs ?? [])],
        ...(d.engine ? { engine: d.engine } : {}),
        tiers: [],
        onRequest: true,
        ...(origin ? { origin } : {}),
        ...extra,
      });
    };
    for (const d of c.campaigns) other('campaign', d, { campaign: d });
    for (const d of c.timings) other('timing', d, { timing: d });
    for (const d of c.proposals) other('proposal', d, { proposed: d.why });
    this.families = out;
    const byName = new Map(this.workspaces.map(w => [w.name, w.dir]));
    for (const w of this.workspaces) this.deps.set(w.dir, w.deps.map(d => byName.get(d)!).filter(Boolean));
  }

  /** a family by name and variant; without a variant, the family's only one or its `engine=native` */
  family(name: string, variant?: string): Family {
    const f = this.byKey.get(keyOf(name, variant ?? '')) ?? (variant === undefined ? this.byKey.get(keyOf(name, 'engine=native')) : undefined);
    if (!f) throw new Error(`no family ${name}${variant ? ` ${variant}` : ''}`);
    return f;
  }

  /** the family a suite is */
  ofSuite(suite: string): Family | undefined {
    return this.bySuite.get(suite);
  }

  /** the campaigns, the timing families */
  campaigns(): Family[] {
    return this.families.filter(f => f.kind === 'campaign');
  }

  timings(): Family[] {
    return this.families.filter(f => f.kind === 'timing');
  }

  /** the workspaces a family's result depends on: its own, and every workspace they depend on, transitively */
  closure(f: Pick<Family, 'workspaces'>): string[] {
    const seen = new Set<string>();
    const visit = (w: string): void => {
      if (seen.has(w)) return;
      seen.add(w);
      for (const d of this.deps.get(w) ?? []) visit(d);
    };
    f.workspaces.forEach(visit);
    return [...seen].sort();
  }

  /** what a job of a family needs to run on a host: its suite as resolved here, its inputs (an enforced job's copy),
   * the data it fetches, and where the gate is in the tree. Absent when the gate is not in the tree. */
  run(f: Family): JobRun | undefined {
    if (!this.tool) return undefined;
    // a campaign's runner runs enforced on its declared inputs, as a suite does: its passes may then be evidence
    if (!f.suite) return { tool: this.tool, ...(f.campaign?.argv ? { inputs: f.inputs } : {}) };
    const fetch: Fetch[] = (f.suite.fetch ?? []).map(n => this.config.fetches[n]!).filter(Boolean);
    return { tool: this.tool, suite: f.suite, inputs: f.inputs, ...(fetch.length ? { fetch } : {}) };
  }

  /** what a request asks of a family on one architecture. `inputs` is the fingerprint of the family's inputs on the
   * request's tree; the time estimate is the family's minutes over its items (a fixed part of 15%, at most 8 s) */
  demand(f: Family, arch: Arch, o: { inputs: string; items?: string[]; strength?: Strength; cores?: number; maxItems?: number; preemptible?: boolean; label?: string; after?: string[] }): Demand {
    const total = f.minutes * MIN;
    const fixedMs = Math.min(total * 0.15, 8_000);
    // stopping a job and continuing it with the rest needs items that run independently: not one coarse item, nor a
    // workspace's test files (npm test runs them all)
    const splittable = f.suite?.report !== 'node-test';
    const run = this.run(f);
    return {
      family: f.name,
      variant: f.variant,
      arch,
      items: o.items ?? f.items,
      inputs: o.inputs,
      strength: o.strength ?? 'required',
      cores: o.cores ?? f.cores,
      fixedMs,
      perItemMs: (total - fixedMs) / f.items.length,
      timeoutMs: f.timeoutMin * MIN,
      ...(f.needs.length ? { needs: f.needs } : {}),
      ...(o.maxItems ? { maxItems: o.maxItems } : {}),
      ...(o.preemptible && f.items.length > 1 && splittable ? { preemptible: true } : {}),
      ...(o.label ? { label: o.label } : {}),
      ...(o.after ? { after: o.after } : {}),
      ...(f.suite ? { suite: f.suite.name } : {}),
      // a suite with a lister whose items are not listed here: the server lists them on a host before it submits, and
      // the event's preemptibility applies once there is more than one
      ...(f.suite?.list && !f.itemized && !o.items ? { itemize: true, ...(o.preemptible && splittable ? { preemptibleListed: true } : {}) } : {}),
      ...(f.memoryHeavy ? { memoryHeavy: true } : {}),
      // elastic (CTK-041): the most workers it may be granted, and whether its items run in batches that grow and shrink
      ...(f.suite?.upTo && f.suite.upTo > (o.cores ?? f.cores) ? { upTo: f.suite.upTo } : {}),
      ...(f.suite?.batch && f.suite.upTo && f.suite.upTo > (o.cores ?? f.cores) ? { batch: f.suite.batch } : {}),
      // a campaign's runner (g.campaign's argv), run in the tree's root on its items by the job contract (GATED_ITEMS
      // in, a line per item in GATED_RESULTS); without one it is planned, not submitted (cli.ts)
      ...(f.campaign?.argv ? { params: { argv: JSON.stringify(f.campaign.argv), runner: 'items' } } : {}),
      ...(run ? { run } : {}),
    };
  }

  /** the data and devices the families need, as a host would have to offer them */
  needs(arch?: Arch): string[] {
    return [...new Set(this.families.filter(f => !arch || f.archs.includes(arch)).flatMap(f => f.needs))].sort();
  }
}

const built = new WeakMap<Config, Catalogue>();
/** a configuration's catalogue, built once */
export const catalogueOf = (config: Config): Catalogue => {
  let c = built.get(config);
  if (!c) built.set(config, (c = new Catalogue({ config })));
  return c;
};
