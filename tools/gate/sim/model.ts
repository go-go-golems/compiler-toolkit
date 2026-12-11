// model.ts — the compiler-toolkit repository as the scenarios see it: its hosts, its check families with their cost,
// what each family's result depends on, and a few kinds of feature work with the checks an agent would ask for.
//
// The families are the catalogue's (src/catalogue.ts), generated from this repository's .gate.d/: their cores, minutes,
// architectures, data and workspaces are the suites'. What the model adds is items, through the catalogue's item
// listers, because a scenario is about items and today's runners report whole suites (design §6.2):
//
//   - test/<ws>: the workspace's test files, from a snapshot of the repository (test-files.json, written by CTK-029's
//     scripts/03-sim-test-files.ts: gated's tests do not read every workspace's test directory);
//   - spec/*: 240 scripts (a model: the spec data is not in the repository);
//   - a suite with records: as many items as the suite expects to pass (corpus programs, ladder runs, bench cells);
//   - anything else (a type-check, apps/gb's checks): one item.
//
// A tree is a version of each workspace (a unit) that differs from main. The hosts are .gate.d/01-hosts.ts's, with the
// data every suite of their architecture needs; `vv` is an imagined second x86-64 machine.
//
// The configuration is a snapshot, sim/config.json (written by sim/freeze-config.ts), not the live .gate.d/: the
// scenarios test the scheduler, and a suite a branch adds must not change what they claim (see that script).

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { findRoot } from '../load.ts';
import type { Config } from '../config.ts';
import type { Suite } from '../types.ts';
import { Catalogue, MIN } from '../src/catalogue.ts';
import type { Family } from '../src/catalogue.ts';
import { changeOf, plan } from '../src/plan.ts';
import type { Change } from '../src/plan.ts';
import type { Arch, Demand, EventClass, HostSpec, RequestSpec, Strength } from '../src/types.ts';

// ------------------------------------------------------------------ items

const named = (n: number, prefix: string): string[] => Array.from({ length: Math.max(1, n) }, (_, i) => `${prefix}${i + 1}`);

/** the test files of each workspace, a snapshot (see the header) */
const TEST_FILES = JSON.parse(readFileSync(new URL('./test-files.json', import.meta.url), 'utf8')) as Record<string, string[]>;
const testFiles = (ws: string): string[] => TEST_FILES[ws] ?? [];

/** what a suite expects to pass on x86-64, in all */
const expected = (s: Suite): number => Object.values(s.expect).reduce((n, e) => n + (typeof e.min === 'number' ? e.min : (e.min.x64 ?? e.min.arm64 ?? 0)), 0);

const PREFIX: [string, string][] = [['corpus/', 'prog'], ['realworld', 'run'], ['libc-test', 'test'], ['bench', 'cell']];

/** the scenarios' items: see the header */
export const MODEL_LISTERS = {
  'test/*': (s: Suite) => testFiles(s.cwd),
  'spec/*': () => named(240, 'script'),
  '*': (s: Suite) => (s.report === 'records' ? named(expected(s), PREFIX.find(([p]) => s.name.startsWith(p))?.[1] ?? 'item') : ['ok']),
};

/** the configuration the scenarios simulate: a snapshot of .gate.d/ (sim/config.json; see the header), with the root
 * of the repository this copy of the gate is in */
const FROZEN = JSON.parse(readFileSync(new URL('./config.json', import.meta.url), 'utf8')) as Omit<Config, 'root' | 'origin'> & { origin: [string, Config['origin'] extends Map<string, infer O> ? O : never][] };
export const CONFIG: Config = { ...FROZEN, root: findRoot(fileURLToPath(new URL('.', import.meta.url))), origin: new Map(FROZEN.origin) };

export const CAT = new Catalogue({
  config: CONFIG,
  listers: MODEL_LISTERS,
  // the corpus build compiles the programs of the torture corpus's native run
  proposedItems: { 'corpus/torture-build': named(1518, 'prog') },
});

// ------------------------------------------------------------------ hosts

const data = (arch?: Arch): string[] => CAT.needs(arch).filter(n => n.startsWith('data:'));

export const HOSTS = {
  /** AMD Ryzen 9 3950X: twelve cores for the gate; the reserved timing CPUs are the `timing` resource, and while a
   * timed run holds it the rest keeps to four cores (design §6.4); the P4 board hangs off it */
  uu: { name: 'uu', arch: 'x64', cores: 12, slots: 2, data: data(), exclusive: { 'board:p4': 1 }, timing: { groups: [[15]], firm: 1, holds: 0 }, quietCores: 4 },
  /** NVIDIA GB10: four Cortex-A725 cores for the gate */
  bling: { name: 'bling', arch: 'arm64', cores: 4, slots: 1, data: data('arm64'), timing: { groups: [[7]], firm: 1, holds: 0 } },
  /** imagined: a second x86-64 machine without the corpora */
  vv: { name: 'vv', arch: 'x64', cores: 8, slots: 1, data: ['data:spec', 'data:wasi-libc-wasi-sdk-34'] },
} satisfies Record<string, HostSpec>;

export const CLUSTER: HostSpec[] = [HOSTS.uu, HOSTS.bling];

// ------------------------------------------------------------------ trees

/** a snapshot, as far as inputs go: a version for each workspace that differs from main */
export interface Tree {
  id: string;
  v: Record<string, number>;
  lock: string;
}

export const MAIN: Tree = { id: 'main', v: {}, lock: 'lock-1' };

const TREES = new Map<string, Tree>([[MAIN.id, MAIN]]);
/** a tree's lockfile: node_modules is provisioned once per host and lockfile */
export const lockOf = (tree: string): string => TREES.get(tree)?.lock ?? MAIN.lock;

let trees = 0;
/** the tree after an edit to some workspaces */
export function edit(t: Tree, units: string[], name?: string): Tree {
  for (const u of units) if (!CAT.workspaces.some(w => w.dir === u)) throw new Error(`no workspace ${u}`);
  const v = { ...t.v };
  const n = ++trees;
  for (const u of units) v[u] = n;
  const out = { id: name ?? `${t.id.split('+')[0]}+${n}`, v, lock: t.lock };
  TREES.set(out.id, out);
  return out;
}

const fnv = (s: string): string => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(16).padStart(8, '0');
};

// ------------------------------------------------------------------ families

export function family(name: string, variant?: string): Family {
  return CAT.family(name, variant);
}

export const families = (): Family[] => CAT.families;

/** the workspaces a family's result depends on */
export const unitsOf = (f: Family): string[] => CAT.closure(f);

/** the fingerprint of a family's inputs on a tree: the versions of the workspaces it depends on, and the lockfile */
export function inputsOf(f: Family, t: Tree): string {
  return fnv(`${t.lock};${unitsOf(f).map(u => `${u}@${t.v[u] ?? 0}`).join(',')}`);
}

// ------------------------------------------------------------------ demands

export interface Ask {
  variant?: string;
  /** default: every architecture the family has */
  arch?: Arch;
  /** a count (the first n), a range [from, to), or the items themselves; default: all */
  items?: number | [number, number] | string[];
  strength?: Strength;
  maxItems?: number;
  /** a job of it may be stopped and continued: applies to families whose items run independently (not `npm test`) */
  preemptible?: boolean;
  label?: string;
  after?: string[];
  /** instead of the family's own width */
  cores?: number;
}

/** what a request asks of one family on a tree, one demand per architecture */
export function ask(t: Tree, name: string, a: Ask = {}): Demand[] {
  const f = family(name, a.variant);
  const chosen = a.items === undefined ? f.items : typeof a.items === 'number' ? f.items.slice(0, a.items) : typeof a.items[0] === 'number' ? f.items.slice(a.items[0], a.items[1] as number) : (a.items as string[]);
  return (a.arch ? [a.arch] : f.archs).map(arch =>
    CAT.demand(f, arch, {
      inputs: inputsOf(f, t),
      items: chosen,
      ...(a.strength ? { strength: a.strength } : {}),
      ...(a.cores !== undefined ? { cores: a.cores } : {}),
      ...(a.maxItems ? { maxItems: a.maxItems } : {}),
      ...(a.preemptible ? { preemptible: true } : {}),
      ...(a.label ? { label: a.label } : {}),
      ...(a.after ? { after: a.after } : {}),
    }),
  );
}

/** the families a full run takes: every suite of the full tier on its default engines (today's `full`) */
export const defaults = (): Family[] => families().filter(f => f.tiers.includes('full') && !f.onRequest && !f.proposed);

/** every family that runs by default: what a pull request needs (today's `full`) */
export function everything(t: Tree, a: Ask = {}): Demand[] {
  return defaults().flatMap(f => ask(t, f.name, { ...a, variant: f.variant }));
}

/** the default families whose inputs differ between two trees (today's `affected`, by declared inputs) */
export function affected(t: Tree, base: Tree, a: Ask = {}): Demand[] {
  return everything(t, a).filter(d => d.inputs !== inputsOf(family(d.family, d.variant), base));
}

// ------------------------------------------------------------------ the planner on the model's trees

/** what a tree changes against a base: the workspaces whose versions differ, as if a file of each had changed */
export function changeBetween(t: Tree, base: Tree): Change {
  const own = CAT.workspaces.map(w => w.dir).filter(d => (t.v[d] ?? 0) !== (base.v[d] ?? 0));
  return changeOf(CAT, own.map(d => `${d}/src/edit.ts`), new Map());
}

/** the requests the planner (src/plan.ts, the configuration's event table) makes of an event on a tree */
export function planned(agent: string, task: string, event: EventClass, t: Tree, base: Tree = MAIN, o: { parts?: { tree: Tree; campaigned: boolean }[]; seeds?: number } = {}): RequestSpec[] {
  return plan({
    event,
    change: changeBetween(t, base),
    inputs: f => inputsOf(f, t),
    tree: t.id,
    requester: agent,
    task,
    cat: CAT,
    ...(o.parts ? { parts: o.parts.map(p => ({ name: p.tree.id, inputs: (f: Family) => inputsOf(f, p.tree), campaigned: p.campaigned })) } : {}),
    ...(o.seeds ? { seeds: o.seeds } : {}),
  }).requests;
}

// ------------------------------------------------------------------ feature work

export interface Feature {
  about: string;
  /** the workspaces an iteration edits */
  units: string[];
  test(t: Tree): Demand[];
  checkpoint(t: Tree): Demand[];
}

export const FEATURES: Record<string, Feature> = {
  'a64-addr': {
    about: 'AArch64 addressing modes in instruction selection (packages/backend/src/a64)',
    units: ['packages/backend'],
    test: t => [...ask(t, 'test/packages/backend', { items: 1 }), ...ask(t, 'spec/native', { arch: 'arm64', items: 40 })],
    checkpoint: t => [...ask(t, 'test/packages/backend'), ...ask(t, 'spec/native', { arch: 'arm64' }), ...ask(t, 'spec/native-checked', { arch: 'arm64' }), ...ask(t, 'spec/rt-native', { arch: 'arm64' }), ...ask(t, 'test/apps/wasm', { arch: 'arm64' }), ...ask(t, 'bench', { arch: 'arm64' })],
  },
  'gvn-loads': {
    about: "load forwarding in mid's optimizer (packages/mid/src/opt/gvn.ts)",
    units: ['packages/mid'],
    // no Csmith below `pr` (design §5): the C corpora stand for it while iterating
    test: t => [...ask(t, 'test/packages/mid', { items: 1 }), ...ask(t, 'corpus/c-testsuite', { items: 60 }), ...ask(t, 'corpus/torture', { items: 200, strength: 'recommended' })],
    checkpoint: t => [...ask(t, 'test/packages/mid'), ...ask(t, 'spec/native-checked', { arch: 'x64' }), ...ask(t, 'corpus/c-testsuite'), ...ask(t, 'corpus/torture')],
  },
  'c-vla': {
    about: 'variable-length arrays in the C front end (apps/c/src/front, sema)',
    units: ['apps/c'],
    test: t => [...ask(t, 'test/apps/c', { items: 3 }), ...ask(t, 'corpus/c-testsuite', { items: 60 })],
    checkpoint: t => [...ask(t, 'test/apps/c'), ...ask(t, 'corpus/c-testsuite'), ...ask(t, 'corpus/torture'), ...ask(t, 'libc-test')],
  },
  'ladder-zstd': {
    about: 'a new rung of the real-world ladder (apps/c/realworld/zstd): an edit of apps/c, until inputs finer than a workspace are declared (design §6.6)',
    units: ['apps/c'],
    test: t => ask(t, 'realworld/zstd', { items: 5 }),
    checkpoint: t => [...ask(t, 'realworld/zstd'), ...ask(t, 'realworld-rt/zstd')],
  },
  'query-joins': {
    about: 'join ordering in Q1 (apps/query)',
    units: ['apps/query'],
    test: t => ask(t, 'test/apps/query', { items: 2 }),
    checkpoint: t => ask(t, 'test/apps/query'),
  },
  'gb-audio': {
    about: 'the audio unit of the Game Boy translator (apps/gb)',
    units: ['apps/gb'],
    test: t => [...ask(t, 'test/apps/gb'), ...ask(t, 'gb/cpu-test')],
    checkpoint: t => [...ask(t, 'test/apps/gb'), ...ask(t, 'gb/cpu-test'), ...ask(t, 'gb/pie-test'), ...ask(t, 'gb/image-check')],
  },
  'rv32-sched': {
    about: 'instruction scheduling in the RV32 backend (packages/backend/src/rv32/sched.ts)',
    units: ['packages/backend'],
    test: t => [...ask(t, 'test/apps/wasm', { arch: 'x64', items: 4 }), ...ask(t, 'spec/rv32-emu', { items: 30 })],
    checkpoint: t => [...ask(t, 'spec/rv32-emu'), ...ask(t, 'corpus/c-testsuite', { variant: 'engine=rv32emu' }), ...ask(t, 'p4/spec')],
  },
  'gate-tooling': {
    about: 'the gate itself (tools/gate)',
    units: ['tools/gate'],
    test: t => ask(t, 'test/tools/gate', { items: 2 }),
    checkpoint: t => ask(t, 'test/tools/gate'),
  },
  'pass-api': {
    about: 'pass instrumentation in the toolkit (packages/toolkit/src/pass.ts): everything depends on it',
    units: ['packages/toolkit'],
    test: t => ask(t, 'test/packages/toolkit'),
    checkpoint: t => [...ask(t, 'test/packages/toolkit'), ...ask(t, 'test/packages/mid'), ...ask(t, 'test/apps/query'), ...ask(t, 'test/apps/typed')],
  },
};

/** a request an agent working on a feature would submit */
export function request(agent: string, feature: string, event: EventClass, t: Tree, base: Tree = MAIN, over: Partial<RequestSpec> = {}): RequestSpec {
  const f = FEATURES[feature];
  if (!f) throw new Error(`no feature ${feature}`);
  // the long runs' jobs can be stopped for more urgent work and continued: their items are independent
  const demands = event === 'test' ? f.test(t) : event === 'checkpoint' ? f.checkpoint(t) : event === 'integrate' ? affected(t, base, { preemptible: true }) : event === 'pr' ? everything(t, { preemptible: true }) : event === 'sweep' ? affected(t, base, { preemptible: true, maxItems: 200 }) : [];
  return { requester: agent, task: feature, event, tree: t.id, demands, ...(event === 'test' ? { budgetMs: 60_000 } : {}), ...over };
}

export { MIN };
