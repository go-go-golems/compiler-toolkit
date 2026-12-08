// types.ts — the gate's data: suites, hosts, the plan the driver sends an agent, the events an agent sends back, and
// the run record (README.md).

import type { GateRecord, RunnerRecord } from './records.ts';

export type Arch = 'x64' | 'arm64';

/** quick: the laptop, type-checks and the tests of changed workspaces; affected: the suites whose workspaces a change
 * reaches, on their hosts; full: every suite on every host (what a PR needs) */
export type Tier = 'quick' | 'affected' | 'full';
export const TIERS: readonly Tier[] = ['quick', 'affected', 'full'];

/** how a job reports its results:
 *  - records:   the runner appends one `ctk-records/2` line per item to the file GATED_RESULTS names (README.md, "Items");
 *  - node-test: `npm test` with reporter.ts injected through NODE_OPTIONS, which appends one such line per test file
 *               and checks mode;
 *  - exit:      no records of its own: one record `ok` from its exit status (a type-check) */
export type Report = 'records' | 'node-test' | 'exit';

export interface Expectation {
  /** at least this many passed; by architecture where they differ */
  min: number | Partial<Record<Arch, number>>;
}

/** a toolchain whose version a suite's results depend on (agent.ts toolchain(): the host's) */
export type Tool = 'node' | 'cc' | 'clang' | 'gcc' | 'make' | 'wasi-sdk';

/** what a suite reads beyond the defaults (inputs.ts; README.md, "Declared inputs") */
export interface InputDecl {
  /** the paths it reads inside each of its own workspaces, relative to it (globs; default: all of it) */
  own?: string[];
  /** other paths of the tree it reads, from the repository's root (globs): another workspace's files it reads without
   * importing the workspace, a file outside the workspaces */
  paths?: string[];
  /** toolchains its results depend on (default: node) */
  tools?: Tool[];
  /** it runs through npm, which reads every workspace's package.json for the workspace list: the list (each
   * workspace's directory and name) is an input, not the files' other contents (inputs.ts, NPM) */
  npm?: boolean;
  /** why it cannot run with only its inputs: it runs in the whole tree, and every change but ticket files selects it */
  unenforced?: string;
}

export interface Suite {
  /** e.g. `spec/native`, `test/apps/c`, `corpus/torture/interp` */
  name: string;
  /** what it checks, one line */
  what: string;
  /** records are keyed `<prefix>/<runner key>` (default: the name) */
  prefix?: string;
  /** relative to the repository */
  cwd: string;
  /** argv; `{work}` (a fresh directory of the job's own), `{thirdParty}` and `{jobs}` are replaced */
  argv: string[];
  /** the argv that prints its items, one per line, and runs nothing (its runner's `--list-items`; the same placeholders,
   * in `cwd`): what GATED_ITEMS may name (items.ts, listItems). Absent: the suite is one item, run whole. */
  list?: string[];
  env?: Record<string, string>;
  report: Report;
  /** the architectures it is checked on; each maps to one host of the run */
  arch: Arch[];
  /** cores it keeps busy (the scheduler packs jobs within a host's budget; the job runs pinned to that many) */
  jobs: number;
  /** expected wall time on uu, for the packing order */
  minutes: number;
  /** killed (its process group) after this long */
  timeout: number;
  /** the workspaces (directories) whose code it runs: its inputs are these and what they depend on (inputs.ts) */
  workspaces: string[];
  /** what it reads beyond its workspaces' defaults, checked by an enforced run (inputs.ts) */
  inputs?: InputDecl;
  /** paths under the host's third-party directory it reads: when one is missing the job fails before it starts */
  data?: string[];
  /** needs the spec suite's test data (fetched by its pinned sha256 before the jobs start) */
  specData?: boolean;
  /** by runner key; a key with no record fails, and so does a passed count below `min` */
  expect: Record<string, Expectation>;
  /** why the records' failures are allowed (a corpus has programs ctk-c refuses): then `min` is the gate */
  failuresAllowed?: string;
  tiers: Tier[];
  /** why it uses much memory: gated admits no such job on a host while a timed run holds it (CTK-029 design §6.4) */
  memoryHeavy?: string;
  /** only when named (`--with NAME` or the suite's name): too slow for every full run */
  optIn?: boolean;
  /** the engine it runs programs on (`interp`, `native`, `rv32emu`): the interpreter's and the RV32 emulator's run only
   * when asked for (`--engines`, or the suite's exact name in `--suites`); native only by default (`select.ts`) */
  engine?: string;
}

export interface Host {
  name: string;
  arch: Arch;
  /** `user@host`; absent: this machine */
  ssh?: string;
  /** copies, caches, locks and logs (`~/` is the host's home) */
  root: string;
  /** a shell file sourced before the agent starts (a constant: no data crosses ssh in a shell string) */
  envFile?: string;
  /** every job's environment on top of the host's (`~/` expanded there) */
  env: Record<string, string>;
  /** the cores jobs run on, each the CPU list of its hardware threads (`'0,16'` on uu: a core and its SMT sibling). The
   * scheduler's budget is their number; a job runs pinned to as many of them as it is wide, its own while it runs. */
  cores: string[];
  /** how many gate runs may use the host at once: the lock queue's slots (another run waits for one) */
  slots: number;
  /** run in a fresh copy of the tree (remote hosts always); otherwise in the worktree itself */
  copy: boolean;
  /** the default third-party directory of the runners there (`$CTK_THIRD_PARTY`), for data checks */
  thirdParty?: string;
  /** gated (CTK-029): it has CPUs reserved for timed runs (tools/uu/timed.sh), the `timing` resource */
  timing?: boolean;
  /** gated: while a timed run holds `timing`, other work keeps to this many cores (design §6.4) */
  quietCores?: number;
  /** gated: other projects share it, so the cores it may use follow its load (design §6.5) */
  shared?: boolean;
  /** gated: the node to run its executor and agents with (default `node` on its PATH) */
  node?: string;
}

/** what the driver sends the agent, one JSON line on stdin (stdin stays open: its end means the driver is gone) */
/** what the driver asks an agent after losing one: reap the dead agents' leftovers on the host and say what remained */
export interface ReapRequest {
  schema: 'ctk-gate-reap/1';
  root: string;
}

export interface Plan {
  schema: 'ctk-gate-plan/1';
  run: string;
  host: Pick<Host, 'name' | 'arch' | 'cores' | 'slots' | 'env' | 'root' | 'thirdParty'>;
  /** the tree to run in (the copy, or the worktree) */
  tree: string;
  /** the tree is this run's copy (removed afterwards unless `keep`), not a worktree */
  copy: boolean;
  /** the run's directory on the host: logs/, records/, work/ */
  dir: string;
  /** npm-ci: provision node_modules (cached by the lockfile's hash); check: require it; none: neither (tests) */
  deps: 'npm-ci' | 'check' | 'none';
  suites: Suite[];
  /** the tree's hash (cache.ts), or null: no cache */
  treeHash: string | null;
  /** run every suite even when it passed on this tree before */
  noCache: boolean;
  /** CTK_COMMIT for runners that record a commit (a copy has no .git) */
  commit: string;
  /** keep the copy and the work directories */
  keep: boolean;
  /** run each job in a copy of the tree holding only its declared inputs, and fail it, naming the file, when it reads
   * another file of the tree (inputs.ts, enforce.ts); absent: in the tree itself */
  enforce?: boolean;
}

export interface Toolchain {
  node: string;
  npm?: string;
  arch: string;
  platform: string;
  /** tool → its version line (missing tools: null) */
  tools: Record<string, string | null>;
}

export interface JobResult {
  suite: string;
  exit: number | null;
  signal: string | null;
  timedOut: boolean;
  ms: number;
  log: string;
  /** the records it wrote (keyed by the runner), or null when it wrote none */
  records: RunnerRecord[] | null;
  /** why there are no records, or why the job could not run */
  error?: string;
  /** the log's last lines, when it failed */
  tail?: string[];
  /** passed already on this tree, suite definition and toolchain: answered from the host's cache, not run */
  cached?: { run: string; date: string };
  /** an enforced run: the files of the tree it tried to read outside its declared inputs */
  outside?: string[];
  /** an enforced run: where it ran (its copy of its inputs), and how many files that holds */
  enforced?: { files: number; traced: boolean };
}

/** what an agent writes on stdout, one JSON line each */
export type AgentEvent =
  | { event: 'hello'; host: string; pid: number; toolchain: Toolchain }
  | { event: 'waiting'; holders: string[] }
  | { event: 'slot'; index: number; cpus: string; waitedMs: number }
  | { event: 'leftovers'; reaped: string[]; running: string[] }
  | { event: 'prepare'; step: string; ok: boolean; ms: number; detail: string }
  | { event: 'start'; suite: string }
  | { event: 'end'; result: JobResult }
  | { event: 'done'; ms: number }
  | { event: 'fatal'; error: string };

export interface Verdict {
  suite: string;
  host: string;
  /** the full record key, or the suite's name for a verdict on the job itself */
  key: string;
  ok: boolean;
  /** why it failed, or what it passed with */
  message: string;
}

export interface HostRun {
  host: string;
  toolchain: Toolchain | null;
  slot: { index: number; cpus: string; waitedMs: number } | null;
  prepare: { step: string; ok: boolean; ms: number; detail: string }[];
  /** why the host could not run its jobs (unreachable, the copy failed, the agent died) */
  error?: string;
  copyMs?: number;
  ms: number;
}

export interface JobRun extends JobResult {
  host: string;
  /** the fingerprint of its declared inputs on this tree with the host's toolchain (inputs.ts) */
  inputs?: string;
  /** its suite allows failures (a corpus): its records' failures are known non-passes */
  failuresAllowed?: boolean;
}

/** the run record: tools/gate/out/runs/<id>.json */
export interface Run {
  schema: 'ctk-gate-run/1';
  id: string;
  tier: Tier;
  started: string;
  finished: string;
  ms: number;
  tree: { hash: string | null; head: string | null; dirty: boolean; worktree: string; changed?: string[] };
  /** the suites the tier takes that had no host in this run (a failure), and why */
  notRun: { suite: string; why: string }[];
  /** the suites left out because --hosts named no host of their architecture (not a failure) */
  leftOut?: { suite: string; arch: string }[];
  hosts: HostRun[];
  jobs: JobRun[];
  records: GateRecord[];
  verdicts: Verdict[];
  verdict: 'pass' | 'fail';
}
