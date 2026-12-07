// model.ts — the compiler-toolkit repository as the scenarios see it: its hosts, its check families with their cost,
// what each family's result depends on, and a few kinds of feature work with the checks an agent would ask for.
//
// The families, their cores, minutes, architectures and data are tools/gate/suites.ts's (commit 0f36cec); the test
// items are the workspaces' test files; the hosts are tools/gate/hosts.ts's. Spec scripts are modelled as 240 items.
// Five families are not in the repository and are marked `proposed`: mid/randomized, csmith, bench/timed, p4/spec
// and corpus/torture-build (the corpus compiled once for every engine).
// `vv` is an imagined second x86-64 machine. In an installation this file is generated from suites.ts.

import type { Arch, Demand, EventClass, HostSpec, RequestSpec, Strength } from '../src/types.ts';

const MIN = 60_000;

// ------------------------------------------------------------------ hosts

const CORPORA = ['data:spec', 'data:wasi-libc', 'data:corpora', 'data:libc-test', 'data:realworld', 'data:gb-roms'];

export const HOSTS = {
  /** AMD Ryzen 9 3950X: twelve cores for the gate; the reserved timing CPUs are the `timing` resource; the P4 board
   * hangs off it */
  uu: { name: 'uu', arch: 'x64', cores: 12, slots: 2, data: CORPORA, exclusive: { timing: 1, 'board:p4': 1 } },
  /** NVIDIA GB10: four Cortex-A725 cores for the gate */
  bling: { name: 'bling', arch: 'arm64', cores: 4, slots: 1, data: ['data:spec'], exclusive: { timing: 1 } },
  /** imagined: a second x86-64 machine without the corpora */
  vv: { name: 'vv', arch: 'x64', cores: 8, slots: 1, data: ['data:spec', 'data:wasi-libc'] },
} satisfies Record<string, HostSpec>;

export const CLUSTER: HostSpec[] = [HOSTS.uu, HOSTS.bling];

// ------------------------------------------------------------------ what a result depends on

/** units of source: workspaces, with packages/backend split by target and apps/c by part */
const UNIT_DEPS: Record<string, string[]> = {
  toolkit: [],
  rv32: [],
  'workbench-pkg': [],
  gate: [],
  mid: ['toolkit'],
  'backend/common': ['toolkit', 'mid', 'rv32'],
  'backend/x64': ['backend/common'],
  'backend/a64': ['backend/common'],
  'backend/rv32': ['backend/common'],
  'backend/wasm': ['backend/common'],
  wasm: ['toolkit', 'mid', 'backend/common'],
  c: ['wasm', 'backend/wasm'],
  'c/libc': ['c'],
  'c/corpus': ['c'],
  'c/realworld': ['c'],
  query: ['toolkit'],
  tensor: ['toolkit'],
  typed: ['toolkit'],
  gb: ['toolkit'],
  'workbench-app': ['c', 'workbench-pkg', 'backend/x64', 'backend/a64', 'backend/rv32'],
  bench: ['c', 'rv32'],
};

function closure(units: string[]): string[] {
  const seen = new Set<string>();
  const visit = (u: string) => {
    if (seen.has(u)) return;
    seen.add(u);
    for (const d of UNIT_DEPS[u] ?? []) visit(d);
  };
  units.forEach(visit);
  return [...seen].sort();
}

/** a snapshot, as far as inputs go: a version for each unit that differs from main */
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
/** the tree after an edit to some units */
export function edit(t: Tree, units: string[], name?: string): Tree {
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

// ------------------------------------------------------------------ check families

export interface Family {
  name: string;
  variant: string;
  archs: Arch[];
  cores: number;
  /** wall time of the whole family on those cores */
  minutes: number;
  timeoutMin: number;
  items: string[];
  /** the units its result depends on, before closure; the native backend is added per architecture */
  units: string[];
  native?: boolean;
  needs?: string[];
  proposed?: boolean;
  /** not part of `integrate` and `pr` unless asked for */
  onRequest?: boolean;
}

const items = (n: number, prefix: string): string[] => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);
const FAMILIES = new Map<string, Family>();
const add = (f: Omit<Family, 'variant' | 'timeoutMin'> & { variant?: string; timeoutMin?: number }): void => {
  const full: Family = { variant: '', timeoutMin: 20, ...f };
  FAMILIES.set(full.variant ? `${full.name}#${full.variant}` : full.name, full);
};

// each workspace's `npm test`: its test files, checks off and on
for (const [ws, cores, minutes, files, units, extra] of [
  ['packages/toolkit', 2, 0.3, 4, ['toolkit'], {}],
  ['packages/mid', 2, 0.3, 6, ['mid'], {}],
  ['packages/rv32', 2, 0.3, 9, ['rv32'], {}],
  ['packages/backend', 2, 0.3, 2, ['backend/x64', 'backend/a64', 'backend/rv32', 'backend/wasm'], {}],
  ['apps/c', 4, 3, 17, ['c', 'c/libc', 'c/corpus', 'c/realworld', 'backend/x64', 'backend/rv32'], { needs: ['data:wasi-libc'] }],
  ['apps/query', 2, 0.3, 6, ['query'], {}],
  ['apps/tensor', 2, 0.5, 5, ['tensor'], {}],
  ['apps/typed', 2, 0.3, 5, ['typed'], {}],
  ['apps/gb', 2, 0.3, 5, ['gb'], {}],
  ['apps/wasm', 4, 1, 23, ['wasm', 'backend/x64', 'backend/a64', 'backend/rv32', 'backend/wasm'], { archs: ['x64', 'arm64'] }],
  ['packages/workbench', 2, 0.3, 5, ['workbench-pkg'], {}],
  ['apps/workbench', 2, 6, 3, ['workbench-app'], { needs: ['data:wasi-libc', 'data:realworld'] }],
  ['tools/bench', 2, 0.3, 1, ['bench'], {}],
  ['tools/gate', 2, 0.5, 7, ['gate'], {}],
] as [string, number, number, number, string[], Partial<Family>][])
  add({ name: `test/${ws}`, archs: ['x64'], cores, minutes, items: items(files, 'file'), units, ...extra });

// the WebAssembly spec suites, one family per way of running them
for (const [mode, units, extra] of [
  ['native', ['wasm'], { native: true, archs: ['x64', 'arm64'], cores: 2 }],
  ['native-checked', ['wasm'], { native: true, archs: ['x64', 'arm64'], cores: 2 }],
  ['rt-native', ['wasm', 'backend/wasm'], { native: true, archs: ['x64', 'arm64'], cores: 2 }],
  ['interp', ['wasm'], { onRequest: true }],
  ['rv32-emu', ['wasm', 'backend/rv32'], { onRequest: true }],
] as [string, string[], Partial<Family>][])
  add({ name: `spec/${mode}`, archs: ['x64'], cores: 1, minutes: 0.6, items: items(240, 'script'), units, needs: ['data:spec'], ...extra });

// the C corpora, one family per engine
for (const [corpus, n, cores, minutes] of [
  ['c-testsuite', 220, 2, { native: 0.8, interp: 2.5, rv32emu: 1.4 }],
  ['torture', 1644, 4, { native: 2.6, interp: 5.8, rv32emu: 6.3 }],
] as [string, number, number, Record<string, number>][])
  for (const engine of ['native', 'interp', 'rv32emu'])
    add({
      name: `corpus/${corpus}`,
      variant: `engine=${engine}`,
      archs: ['x64'],
      cores,
      minutes: minutes[engine]!,
      timeoutMin: 30,
      items: items(n, 'prog'),
      units: ['c/corpus', 'c/libc', ...(engine === 'rv32emu' ? ['backend/rv32'] : [])],
      native: engine === 'native',
      needs: ['data:corpora', 'data:wasi-libc'],
      onRequest: engine !== 'native',
    });

add({ name: 'libc-test', variant: 'engine=native', archs: ['x64'], cores: 1, minutes: 2, timeoutMin: 15, items: items(120, 'test'), units: ['c/libc'], native: true, needs: ['data:libc-test', 'data:wasi-libc'] });
add({ name: 'bench', archs: ['x64', 'arm64'], cores: 2, minutes: 1.6, items: items(169, 'cell'), units: ['bench', 'wasm'], native: true });

// the real-world ladder: one family per project, plain and round-tripped through Wasm
const LADDER: Record<string, [minutes: number, runs: number, timeoutMin?: number]> = {
  chibicc: [1, 52],
  cjson: [0.4, 22],
  coremark: [0.2, 5],
  doom: [1, 8],
  embench: [0.2, 19],
  lua: [0.6, 8],
  micropython: [8, 387],
  quickjs: [0.4, 8],
  sqlite: [1, 4],
  xz: [12, 20, 45],
  zlib: [0.4, 7],
  zstd: [7, 14],
};
export const PROJECTS = Object.keys(LADDER);
for (const [p, [minutes, runs, timeoutMin]] of Object.entries(LADDER))
  for (const group of ['realworld', 'realworld-rt'])
    add({ name: `${group}/${p}`, variant: 'engine=native', archs: ['x64'], cores: 2, minutes, timeoutMin: timeoutMin ?? 20, items: items(runs, 'run'), units: ['c/realworld', 'c/libc', `rw/${p}`, ...(group === 'realworld-rt' ? ['backend/wasm'] : [])], native: true, needs: ['data:realworld', 'data:wasi-libc'] });

add({ name: 'gb/cpu-test', archs: ['x64'], cores: 1, minutes: 0.2, timeoutMin: 15, items: ['ok'], units: ['gb'] });
add({ name: 'gb/pie-test', archs: ['x64'], cores: 1, minutes: 0.1, timeoutMin: 15, items: ['ok'], units: ['gb'] });
add({ name: 'gb/image-check', archs: ['x64'], cores: 1, minutes: 1.7, timeoutMin: 15, items: ['ok'], units: ['gb'], needs: ['data:gb-roms'] });

// proposed in this design, not in suites.ts
add({ name: 'mid/randomized', archs: ['x64'], cores: 2, minutes: 10_000 * (20 / MIN), items: items(10_000, 'seed'), units: ['mid'], proposed: true, onRequest: true });
add({ name: 'csmith', variant: 'engine=native', archs: ['x64'], cores: 2, minutes: 2_000 * (900 / MIN), timeoutMin: 60, items: items(2_000, 'seed'), units: ['c', 'c/libc'], native: true, needs: ['data:wasi-libc'], proposed: true, onRequest: true });
// its cores are the reserved ones, which the `timing` resource stands for: it takes none of the gate's
add({ name: 'bench/timed', archs: ['x64', 'arm64'], cores: 0, minutes: 6, items: items(13, 'kernel'), units: ['bench', 'wasm'], native: true, needs: ['timing'], proposed: true, onRequest: true });
add({ name: 'corpus/torture-build', archs: ['x64'], cores: 4, minutes: 55 / 60, items: items(1644, 'prog'), units: ['c/corpus', 'c/libc'], needs: ['data:corpora', 'data:wasi-libc'], proposed: true, onRequest: true });
add({ name: 'p4/spec', archs: ['x64'], cores: 1, minutes: 9, timeoutMin: 30, items: items(240, 'script'), units: ['wasm', 'backend/rv32'], needs: ['board:p4', 'data:spec'], proposed: true, onRequest: true });

export function family(name: string, variant?: string): Family {
  const f = FAMILIES.get(variant ? `${name}#${variant}` : name) ?? FAMILIES.get(`${name}#engine=native`);
  if (!f) throw new Error(`no family ${name}${variant ? ` ${variant}` : ''}`);
  return f;
}

export const families = (): Family[] => [...FAMILIES.values()];

/** the units a family's result depends on, on one architecture */
export function unitsOf(f: Family, arch: Arch): string[] {
  return closure([...f.units, ...(f.native ? [arch === 'arm64' ? 'backend/a64' : 'backend/x64'] : [])]);
}

/** the fingerprint of a family's inputs on a tree: the versions of the units it depends on, and the lockfile */
export function inputsOf(f: Family, arch: Arch, t: Tree): string {
  return fnv(`${t.lock};${unitsOf(f, arch).map(u => `${u}@${t.v[u] ?? 0}`).join(',')}`);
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
  const total = f.minutes * MIN;
  const fixedMs = Math.min(total * 0.15, 8_000);
  const perItemMs = (total - fixedMs) / f.items.length;
  const chosen = a.items === undefined ? f.items : typeof a.items === 'number' ? f.items.slice(0, a.items) : typeof a.items[0] === 'number' ? f.items.slice(a.items[0], a.items[1] as number) : (a.items as string[]);
  return (a.arch ? [a.arch] : f.archs).map(arch => ({
    family: f.name,
    variant: f.variant,
    arch,
    items: chosen,
    inputs: inputsOf(f, arch, t),
    strength: a.strength ?? 'required',
    cores: a.cores ?? f.cores,
    fixedMs,
    perItemMs,
    timeoutMs: f.timeoutMin * MIN,
    ...(f.needs ? { needs: f.needs } : {}),
    ...(a.maxItems ? { maxItems: a.maxItems } : {}),
    ...(a.preemptible && !f.name.startsWith('test/') && f.items.length > 1 ? { preemptible: true } : {}),
    ...(a.label ? { label: a.label } : {}),
    ...(a.after ? { after: a.after } : {}),
  }));
}

/** every family that runs by default: what a pull request needs (today's `full`) */
export function everything(t: Tree, a: Ask = {}): Demand[] {
  return families()
    .filter(f => !f.onRequest)
    .flatMap(f => ask(t, f.name, { ...a, variant: f.variant }));
}

/** the default families whose inputs differ between two trees (today's `affected`, by declared inputs) */
export function affected(t: Tree, base: Tree, a: Ask = {}): Demand[] {
  return everything(t, a).filter(d => d.inputs !== inputsOf(family(d.family, d.variant), d.arch, base));
}

// ------------------------------------------------------------------ feature work

export interface Feature {
  about: string;
  /** what an iteration edits */
  units: string[];
  test(t: Tree): Demand[];
  checkpoint(t: Tree): Demand[];
}

export const FEATURES: Record<string, Feature> = {
  'a64-addr': {
    about: 'AArch64 addressing modes in instruction selection (packages/backend/src/a64)',
    units: ['backend/a64'],
    test: t => [...ask(t, 'test/packages/backend', { items: 1 }), ...ask(t, 'spec/native', { arch: 'arm64', items: 40 })],
    checkpoint: t => [...ask(t, 'test/packages/backend'), ...ask(t, 'spec/native', { arch: 'arm64' }), ...ask(t, 'spec/native-checked', { arch: 'arm64' }), ...ask(t, 'spec/rt-native', { arch: 'arm64' }), ...ask(t, 'test/apps/wasm', { arch: 'arm64' }), ...ask(t, 'bench', { arch: 'arm64' })],
  },
  'gvn-loads': {
    about: "load forwarding in mid's optimizer (packages/mid/src/opt/gvn.ts)",
    units: ['mid'],
    test: t => [...ask(t, 'test/packages/mid', { items: 1 }), ...ask(t, 'mid/randomized', { items: 100 }), ...ask(t, 'corpus/torture', { items: 200, strength: 'recommended' })],
    checkpoint: t => [...ask(t, 'test/packages/mid'), ...ask(t, 'mid/randomized', { items: 1000 }), ...ask(t, 'spec/native-checked', { arch: 'x64' }), ...ask(t, 'corpus/c-testsuite')],
  },
  'c-vla': {
    about: 'variable-length arrays in the C front end (apps/c/src/front, sema)',
    units: ['c'],
    test: t => [...ask(t, 'test/apps/c', { items: 3 }), ...ask(t, 'corpus/c-testsuite', { items: 60 })],
    checkpoint: t => [...ask(t, 'test/apps/c'), ...ask(t, 'corpus/c-testsuite'), ...ask(t, 'corpus/torture'), ...ask(t, 'libc-test')],
  },
  'ladder-zstd': {
    about: 'a new rung of the real-world ladder (apps/c/realworld/zstd)',
    units: ['rw/zstd'],
    test: t => ask(t, 'realworld/zstd', { items: 5 }),
    checkpoint: t => [...ask(t, 'realworld/zstd'), ...ask(t, 'realworld-rt/zstd')],
  },
  'query-joins': {
    about: 'join ordering in Q1 (apps/query)',
    units: ['query'],
    test: t => ask(t, 'test/apps/query', { items: 2 }),
    checkpoint: t => ask(t, 'test/apps/query'),
  },
  'gb-audio': {
    about: 'the audio unit of the Game Boy translator (apps/gb)',
    units: ['gb'],
    test: t => [...ask(t, 'test/apps/gb'), ...ask(t, 'gb/cpu-test')],
    checkpoint: t => [...ask(t, 'test/apps/gb'), ...ask(t, 'gb/cpu-test'), ...ask(t, 'gb/pie-test'), ...ask(t, 'gb/image-check')],
  },
  'rv32-sched': {
    about: 'instruction scheduling in the RV32 backend (packages/backend/src/rv32/sched.ts)',
    units: ['backend/rv32'],
    test: t => [...ask(t, 'test/apps/wasm', { arch: 'x64', items: 4 }), ...ask(t, 'spec/rv32-emu', { items: 30 })],
    checkpoint: t => [...ask(t, 'spec/rv32-emu'), ...ask(t, 'corpus/c-testsuite', { variant: 'engine=rv32emu' }), ...ask(t, 'p4/spec')],
  },
  'gate-tooling': {
    about: 'the gate itself (tools/gate)',
    units: ['gate'],
    test: t => ask(t, 'test/tools/gate', { items: 2 }),
    checkpoint: t => ask(t, 'test/tools/gate'),
  },
  'pass-api': {
    about: "pass instrumentation in the toolkit (packages/toolkit/src/pass.ts): everything depends on it",
    units: ['toolkit'],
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
