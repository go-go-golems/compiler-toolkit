// plan-snapshot.ts — what the planner decides, as plain JSON, for the "same plans before and after" check of CTK-029
// phase 7 (design-doc/02 §7): this repository's setup moved from tools/gate/*.ts into .gate.d/, and nothing about what
// runs may change. The snapshot holds
//
//   - every family of the catalogue: its name, variant, architectures, cores, minutes, timeout, items, needs, engine,
//     tiers, whether it runs only on request, and its resolved inputs (the globs from the root, the workspaces, the data,
//     the tools, the npm workspace list, and the hash of its definition: what a fingerprint takes of how it runs);
//   - for each case (the pull requests of 2026-12-07, and phase 6's single changed files) and each event: the requests
//     the planner makes, demand by demand, with a stub fingerprint (family|variant|arch), since the harness part of
//     the real one changes with the move (README.md, "Declared inputs").
//
// It depends on no module of the gate: the caller gives the families and a plan function, so that the same code
// snapshots the planner before the move (fixtures/plans-phase7.json, written by the ticket's scripts/06) and after it
// (plan.test.ts).

/** a family as the snapshot reads it */
export interface FamilyLike {
  name: string;
  variant: string;
  suite: { name: string } | null;
  archs: string[];
  cores: number;
  minutes: number;
  timeoutMin: number;
  items: string[];
  itemized: boolean;
  workspaces: string[];
  inputs: { globs: string[]; own: string[]; workspaces: string[]; data: string[]; tools: string[]; npm?: string[]; unenforced?: string; definition?: string };
  needs: string[];
  engine?: string;
  tiers: string[];
  onRequest: boolean;
  memoryHeavy?: boolean;
}

export interface DemandLike {
  family: string;
  variant: string;
  arch: string;
  items: string[];
  inputs: string;
  strength: string;
  cores: number;
  fixedMs: number;
  perItemMs: number;
  timeoutMs: number;
  needs?: string[];
  maxItems?: number;
  preemptible?: boolean;
  label?: string;
  after?: string[];
  suite?: string;
  itemize?: boolean;
  params?: Record<string, string>;
  memoryHeavy?: boolean;
}

export interface PlanLike {
  requests: { event: string; task: string; demands: DemandLike[]; budgetMs?: number; weight?: number }[];
  onRequest: string[];
}

export interface Case {
  name: string;
  files: string[];
  roots: Record<string, unknown>;
}

/** a long item list as its count and ends (a campaign's 440 seeds) */
const items = (xs: string[]): string[] | { n: number; first: string; last: string } => (xs.length > 8 ? { n: xs.length, first: xs[0]!, last: xs[xs.length - 1]! } : xs);

const round = (x: number): number => Math.round(x * 1000) / 1000;

export function familySnapshot(f: FamilyLike): Record<string, unknown> {
  const i = f.inputs;
  return {
    key: f.variant ? `${f.name}#${f.variant}` : f.name,
    suite: f.suite?.name ?? null,
    archs: f.archs,
    cores: f.cores,
    minutes: round(f.minutes),
    timeoutMin: f.timeoutMin,
    items: items(f.items),
    itemized: f.itemized,
    workspaces: f.workspaces,
    needs: f.needs,
    engine: f.engine ?? null,
    tiers: f.tiers,
    onRequest: f.onRequest,
    memoryHeavy: !!f.memoryHeavy,
    inputs: { globs: i.globs, own: i.own, workspaces: i.workspaces, data: i.data, tools: i.tools, npm: i.npm ?? null, unenforced: i.unenforced ?? null, definition: i.definition ?? null },
  };
}

export function demandSnapshot(d: DemandLike): Record<string, unknown> {
  return {
    family: d.family,
    variant: d.variant,
    arch: d.arch,
    items: items(d.items),
    inputs: d.inputs,
    strength: d.strength,
    cores: d.cores,
    fixedMs: round(d.fixedMs),
    perItemMs: round(d.perItemMs),
    timeoutMs: d.timeoutMs,
    needs: d.needs ?? [],
    maxItems: d.maxItems ?? null,
    preemptible: !!d.preemptible,
    label: d.label ?? null,
    after: d.after ?? [],
    suite: d.suite ?? null,
    itemize: !!d.itemize,
    params: d.params ?? null,
    memoryHeavy: !!d.memoryHeavy,
  };
}

export const EVENTS = ['test', 'checkpoint', 'pr', 'integrate', 'timing', 'sweep', 'campaign'] as const;

/** the families, every distinct demand, and per case and event the plan (its demands by index) */
export function snapshot(families: FamilyLike[], cases: Case[], planOf: (event: (typeof EVENTS)[number], c: Case) => PlanLike): { families: Record<string, unknown>[]; demands: string[]; plans: Record<string, unknown>[] } {
  const plans: Record<string, unknown>[] = [];
  // each distinct demand once (as JSON); a plan names its demands by their index here
  const demands: string[] = [];
  const index = new Map<string, number>();
  const ref = (d: DemandLike): number => {
    const k = JSON.stringify(demandSnapshot(d));
    let i = index.get(k);
    if (i === undefined) index.set(k, (i = demands.push(k) - 1));
    return i;
  };
  for (const c of cases)
    for (const event of EVENTS) {
      let p: PlanLike;
      try {
        p = planOf(event, c);
      } catch (e) {
        plans.push({ case: c.name, event, error: (e as Error).message });
        continue;
      }
      plans.push({
        case: c.name,
        event,
        onRequest: [...p.onRequest].sort(),
        requests: p.requests.map(r => ({ event: r.event, task: r.task, budgetMs: r.budgetMs ?? null, weight: r.weight ?? null, demands: r.demands.map(ref) })),
      });
    }
  return { families: families.map(familySnapshot), demands, plans };
}

/** phase 6's single changed files (CTK-029 scripts/04): where declared inputs differ from whole workspaces */
export const ONE_FILE = [
  'apps/c/test/realworld.test.ts',
  'apps/c/realworld/zstd/manifest.json',
  'apps/c/corpus/gcc-torture.ts',
  'packages/mid/test/opt.test.ts',
  'apps/wasm/test/remat.test.ts',
  'apps/wasm/bench/results/2026-12-06-picocalc-p4-ours-r5.json',
  'apps/c/README.md',
  'tools/uu/timed.sh',
  '.github/workflows/test.yml',
  'README.md',
];
