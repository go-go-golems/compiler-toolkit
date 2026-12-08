// catalogue.ts — the check families gated schedules, generated from tools/gate/suites.ts (design §6.1), so that
// families, variants, cores, typical minutes and data needs have one source.
//
// One suite is one family on each of its architectures:
//
//   - a suite run on one engine of a corpus or a project (`corpus/torture/native`, `realworld/sqlite/interp`,
//     `libc-test/native`: it has an `engine` and a `prefix`, and its name ends in `/<engine>`) is the family without
//     the engine (`corpus/torture`, `realworld/sqlite`, `libc-test`) and the variant `engine=<engine>`;
//   - any other suite is the family of its own name, variant ''.
//
// A family's items stay coarse, one item per suite (the suite's name), until its runner writes per-item records
// (design §6.2, phase 3). An item lister given for a suite replaces that one item with the suite's own items; phase 3
// registers its listers in items.ts, and nothing else of the catalogue changes when it does.
//
// A family's inputs are its suite's declared inputs (tools/gate/inputs.ts, design §6.6): its workspaces or the parts of
// them it reads, what they depend on, root files, data and toolchains. A proposed family declares its own.
//
// Four families are not suites of tools/gate and are marked `proposed`, each with the part of the design that wants it.

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolve as resolveInputs } from '../../gate/inputs.ts';
import type { Resolved } from '../../gate/inputs.ts';
import { matches, ON_REQUEST, readWorkspaces } from '../../gate/select.ts';
import type { Workspace } from '../../gate/select.ts';
import { SUITES } from '../../gate/suites.ts';
import type { InputDecl, Suite, Tier } from '../../gate/types.ts';
import { LISTERS } from './items.ts';
import type { Arch, Demand, Strength } from './types.ts';

export const MIN = 60_000;

/** the repository this file is in */
export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

/** a suite's own items, or null: it reports as one item (the default until its runner writes per-item records) */
export type ItemLister = (suite: Suite) => string[] | null;

export interface Family {
  name: string;
  variant: string;
  /** the suite it is (null: a proposed family) */
  suite: Suite | null;
  archs: Arch[];
  /** cores a job of it keeps busy (suites.ts `jobs`) */
  cores: number;
  /** wall time of all its items on those cores, on uu (suites.ts `minutes`) */
  minutes: number;
  timeoutMin: number;
  items: string[];
  /** whether `items` came from a lister (false: the one coarse item) */
  itemized: boolean;
  /** the workspaces it declares */
  workspaces: string[];
  /** what it reads (tools/gate/inputs.ts): its suite's declaration resolved, or a proposed family's own */
  inputs: Resolved;
  /** host data (`data:<name>` under the host's third-party directory, `data:spec`) and exclusive resources it needs */
  needs: string[];
  engine?: string;
  tiers: Tier[];
  /** runs only when asked for: a slow engine (`--engines`), or an opt-in suite */
  onRequest: boolean;
  /** not a suite of tools/gate: why the design wants it */
  proposed?: string;
  /** not admitted beside a timed run (suites.ts `memoryHeavy`) */
  memoryHeavy?: boolean;
}

export const keyOf = (name: string, variant: string): string => (variant ? `${name}#${variant}` : name);

/** a suite's family and variant (see the header) */
export function familyName(s: Suite): { name: string; variant: string } {
  if (s.engine && s.prefix && s.name.endsWith(`/${s.engine}`)) return { name: s.name.slice(0, -(s.engine.length + 1)), variant: `engine=${s.engine}` };
  return { name: s.name, variant: '' };
}

/** what a suite needs on a host, as the scheduler names it */
export const needsOf = (s: Suite): string[] => [...(s.specData ? ['data:spec'] : []), ...(s.data ?? []).map(d => `data:${d}`)];

/** the families gated proposes beyond tools/gate's suites (design §5, §6.2, §1); `proposed` says which part wants each */
const PROPOSED: (Omit<Family, 'itemized' | 'inputs'> & { declare?: InputDecl })[] = [
  {
    name: 'csmith',
    variant: 'engine=native',
    suite: null,
    archs: ['x64'],
    cores: 2,
    minutes: (2_000 * 0.9) / 60,
    timeoutMin: 60,
    items: Array.from({ length: 2_000 }, (_, i) => `seed${i + 1}`),
    workspaces: ['apps/c'],
    needs: ['data:wasi-libc-wasi-sdk-34'],
    engine: 'native',
    tiers: [],
    onRequest: true,
    proposed: "design §5: Csmith once at `pr`, on the final tree, as a campaign (today CTK-011's scripts/40-csmith.ts; its items are seeds)",
  },
  {
    name: 'bench/timed',
    variant: '',
    suite: null,
    archs: ['x64', 'arm64'],
    // its cores are the reserved timing CPUs, which the `timing` resource stands for: it takes none of the gate's
    cores: 0,
    minutes: 6,
    timeoutMin: 20,
    items: ['timed'],
    workspaces: ['tools/bench'],
    declare: { paths: ['tools/uu/timed.sh', 'tools/uu/calib.c'], tools: ['node', 'cc', 'clang', 'gcc', 'make'] },
    needs: ['timing'],
    tiers: [],
    onRequest: true,
    proposed: 'design §5 and §6.4: the `timing` event, a run of tools/uu/timed.sh holding the reserved CPUs; not a suite: tools/bench/uu.sh submits it, its command in the demand\'s params (CTK-029 phase 5)',
  },
  {
    name: 'corpus/torture-build',
    variant: '',
    suite: null,
    archs: ['x64'],
    cores: 4,
    minutes: 55 / 60,
    timeoutMin: 20,
    items: ['build'],
    workspaces: ['apps/c'],
    needs: ['data:gcc-torture/gcc/testsuite/gcc.c-torture/execute', 'data:wasi-libc-wasi-sdk-34'],
    tiers: [],
    onRequest: true,
    proposed: "design §6.2: the corpus compiled once, before every engine's run (`after` ordering); today each engine's suite compiles it itself",
  },
  {
    name: 'p4/spec',
    variant: '',
    suite: null,
    archs: ['x64'],
    cores: 1,
    minutes: 9,
    timeoutMin: 30,
    items: ['spec'],
    workspaces: ['apps/wasm'],
    needs: ['board:p4', 'data:spec'],
    tiers: [],
    onRequest: true,
    proposed: 'design §1: the ESP32-P4 board as an exclusive resource of uu; the spec suite on the board is its first user',
  },
];

export interface CatalogueOptions {
  /** default: tools/gate's SUITES */
  suites?: Suite[];
  /** by suite pattern (select.ts `matches`: a name, a prefix up to a slash, or a glob); default: items.ts's LISTERS */
  listers?: Record<string, ItemLister>;
  /** default: the repository's (tools/gate/select.ts readWorkspaces) */
  workspaces?: Workspace[];
  /** include the proposed families (default true) */
  proposed?: boolean;
  /** items of proposed families, by family key, instead of their own (they have no runner to list them yet) */
  proposedItems?: Record<string, string[]>;
}

export class Catalogue {
  readonly families: Family[];
  readonly workspaces: Workspace[];
  private byKey = new Map<string, Family>();
  private bySuite = new Map<string, Family>();
  private deps = new Map<string, string[]>();

  constructor(o: CatalogueOptions = {}) {
    const suites = o.suites ?? SUITES;
    const listers = o.listers ?? LISTERS;
    this.workspaces = o.workspaces ?? readWorkspaces(REPO);
    const out: Family[] = [];
    for (const s of suites) {
      const { name, variant } = familyName(s);
      const lister = Object.entries(listers).find(([p]) => matches(s.name, p))?.[1];
      const listed = lister?.(s) ?? null;
      if (listed && !listed.length) throw new Error(`the item lister of ${s.name} listed no items`);
      const f: Family = {
        name,
        variant,
        suite: s,
        archs: [...s.arch],
        cores: s.jobs,
        minutes: s.minutes,
        timeoutMin: s.timeout,
        items: listed ?? [s.name],
        itemized: !!listed,
        workspaces: [...s.workspaces],
        inputs: resolveInputs(s, this.workspaces),
        needs: needsOf(s),
        ...(s.engine ? { engine: s.engine } : {}),
        tiers: [...s.tiers],
        onRequest: !!s.optIn || (!!s.engine && ON_REQUEST.includes(s.engine)),
        ...(s.memoryHeavy ? { memoryHeavy: true } : {}),
      };
      if (this.byKey.has(keyOf(name, variant))) throw new Error(`two suites make the family ${keyOf(name, variant)}`);
      out.push(f);
      this.byKey.set(keyOf(name, variant), f);
      this.bySuite.set(s.name, f);
    }
    if (o.proposed ?? true)
      for (const { declare, ...p } of PROPOSED) {
        const items = o.proposedItems?.[keyOf(p.name, p.variant)];
        const data = p.needs.filter(n => n.startsWith('data:')).map(n => n.slice(5));
        const inputs = resolveInputs({ name: p.name, workspaces: p.workspaces, data, ...(declare ? { inputs: declare } : {}) }, this.workspaces);
        const f: Family = { ...p, inputs, ...(items ? { items } : {}), itemized: true };
        out.push(f);
        this.byKey.set(keyOf(f.name, f.variant), f);
      }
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

  /** the family a suite of tools/gate is */
  ofSuite(suite: string): Family | undefined {
    return this.bySuite.get(suite);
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

  /** what a request asks of a family on one architecture. `inputs` is the fingerprint of the family's inputs on the
   * request's tree; the time estimate is the family's minutes over its items (a fixed part of 15%, at most 8 s) */
  demand(f: Family, arch: Arch, o: { inputs: string; items?: string[]; strength?: Strength; cores?: number; maxItems?: number; preemptible?: boolean; label?: string; after?: string[] }): Demand {
    const total = f.minutes * MIN;
    const fixedMs = Math.min(total * 0.15, 8_000);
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
      // stopping a job and continuing it with the rest needs items that run independently: not one coarse item
      ...(o.preemptible && f.items.length > 1 && !f.name.startsWith('test/') ? { preemptible: true } : {}),
      ...(o.label ? { label: o.label } : {}),
      ...(o.after ? { after: o.after } : {}),
      ...(f.suite ? { suite: f.suite.name } : {}),
      // a suite with a lister whose items are not listed here: the server lists them on a host before it submits
      ...(f.suite?.list && !f.itemized && !o.items ? { itemize: true } : {}),
      ...(f.memoryHeavy ? { memoryHeavy: true } : {}),
    };
  }

  /** the data and devices the families need, as a host would have to offer them */
  needs(arch?: Arch): string[] {
    return [...new Set(this.families.filter(f => !arch || f.archs.includes(arch)).flatMap(f => f.needs))].sort();
  }
}

let shared: Catalogue | null = null;
/** the repository's catalogue, built once */
export const catalogue = (): Catalogue => (shared ??= new Catalogue());
