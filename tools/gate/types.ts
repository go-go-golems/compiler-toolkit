// types.ts — the gate's data: what a repository declares in .gate.d/ (suites, hosts, events, campaigns, timing and
// proposed families, data to fetch, the server's deployment: docs/config-api.md), and what a job
// reports.

import type { RunnerRecord } from './records.ts';

export type Arch = 'x64' | 'arm64';

/** the tiers a suite belongs to: `full` is what a pull request's gate takes (the planner's `tier` of an event, events in
 * .gate.d/); `quick` and `affected` were the old driver's (a type-check is `quick` only) */
export type Tier = 'quick' | 'affected' | 'full';

/** how a job reports its results:
 *  - records:   the runner appends one `ctk-records/2` line per item to the file GATED_RESULTS names (docs/user-guide.md §3);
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

/** what a suite reads beyond the defaults (inputs.ts; docs/user-guide.md §5) */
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
  /** the cores a job of it is given and its runner's parallelism (`{jobs}`); the least it is granted when it has a range
   * (`upTo`). The scheduler charges what the suite was measured to use (CTK-040) */
  jobs: number;
  /** elastic (CTK-041): the most workers a job of it may be granted when a host has room nobody waits for. Without
   * `batch` the grant is fixed at the job's start and is its `{jobs}`; with `batch` it changes while the job runs */
  upTo?: number;
  /** elastic while running (CTK-041): run the items in runner processes of at most this many items each, with `{jobs}`
   * 1 and a work directory each, as many at once as the job's grant; the runner must run exactly GATED_ITEMS, write only
   * into `{work}`, and be safe beside another process of itself */
  batch?: number;
  /** expected wall time on uu, for the packing order */
  minutes: number;
  /** killed (its process group) after this long */
  timeout: number;
  /** the workspaces (directories) whose code it runs: its inputs are these and what they depend on (inputs.ts) */
  workspaces: string[];
  /** what it reads beyond its workspaces' defaults, checked by an enforced run (inputs.ts) */
  inputs?: InputDecl;
  /** paths under the host's third-party directory it reads that must be there already: only a host that has them runs
   * it, and with none the demand fails at submission */
  data?: string[];
  /** data its job fetches before it runs, by name (`g.fetch`: a command of the repository, e.g. the spec suite's
   * pinned archive), on whichever host runs the job: no host needs it beforehand; each name is also a data pin of its
   * fingerprint */
  fetch?: string[];
  /** by runner key (a record's `key`, which the runner chooses: not a script's or a test's name); a key with no record
   * fails, naming the keys the records have (`no record with key "tag" (expected at least 6 passed); the records have
   * keys: eh`), and so does a passed count below `min` */
  expect: Record<string, Expectation>;
  /** why the records' failures are allowed (a corpus has programs ctk-c refuses): then `min` is the gate */
  failuresAllowed?: string;
  tiers: Tier[];
  /** why it uses much memory: gated admits no such job on a host while a timed run holds it (CTK-029 design §6.4) */
  memoryHeavy?: string;
  /** only when named: its exact name in `--suites` (the planner takes it then; `--engines` does not): too slow for
   * every full run */
  optIn?: boolean;
  /** the engine it runs programs on (`interp`, `native`, `rv32emu`): the interpreter's and the RV32 emulator's run only
   * when asked for (`--engines`, or the suite's exact name in `--suites`); native only by default (`g.onRequest`) */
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
  /** the default third-party directory of the runners there (`$CTK_THIRD_PARTY`), for data checks */
  thirdParty?: string;
  /** gated (CTK-029, CTK-042, CTK-043): the timing CPUs, by L3 group. Each CPU is a slot: one timed item measures on it at
   * once (tools/uu/timed.sh, under that CPU's lock: the first CPU's is ~/ctk-uu/.timing.lock, another's
   * ~/ctk-uu/.timing.CPU.lock), and its group is kept idle while any of its slots measures. `holds`: the gate cores a
   * group takes from the host's capacity while one of its slots is in use (absent: none, the groups are outside
   * `cores`); with `holds`, `cores` may include the groups, which are the gate's while no slot of them is in use.
   * `firm`: how many groups, the first ones, a timed item takes whenever one is free (the host quiets for it); the
   * others are elastic, taken only while no other job waits on the host and their hold fits beside its work
   * (absent: every group is firm) */
  timing?: { groups: number[][]; firm?: number; holds?: number };
  /** gated: while a timed run holds `timing`, other work keeps to this many cores (design §6.4) */
  quietCores?: number;
  /** gated: other projects share it, so the cores it may use follow its load (design §6.5) */
  shared?: boolean;
  /** gated: the node to run its executor and agents with (default `node` on its PATH) */
  node?: string;
  /** gated: resources only one job at a time may hold there, and how many (a device: `board:p4`) */
  exclusive?: Record<string, number>;
}

// ------------------------------------------------------------------ events: how much each one tests

/** the events, in the order of their rank (src/policy.ts) */
export type Event = 'timing' | 'test' | 'checkpoint' | 'integrate' | 'pr' | 'sweep' | 'campaign';
export const EVENTS: readonly Event[] = ['test', 'checkpoint', 'pr', 'integrate', 'timing', 'sweep', 'campaign'];

/** what a row of the event table takes: suites matching `suites` (names, prefixes up to a slash, globs) that
 *  own: a workspace the change edits itself holds (a workspace's own tests also when one of its Markdown files changed);
 *  reached: the change reaches (it reads a changed file);
 *  rest: the change does not reach */
export interface Take {
  suites: string[];
  when: 'own' | 'reached' | 'rest';
  strength: 'required' | 'recommended';
  why: string;
}

export interface EventPolicy {
  sentBy: string;
  /** what it runs, in a sentence */
  runs: string;
  take: Take[];
  /** only suites of this tier (null: the patterns alone decide) */
  tier: 'full' | null;
  /** may it select every suite (false below `pr`) */
  mayTakeEverything: boolean;
  /** the campaigns (`g.campaign`): none; once: on this tree, each whose workspaces the change reaches; unless-parts: as
   * once, unless every part ran its own; all: it is a campaign, every one of them */
  campaigns: 'none' | 'once' | 'unless-parts' | 'all';
  /** a campaign's items at this event (its seeds; default: the campaign's own count) */
  campaignItems?: number;
  /** a timed run (a timing family, `g.timing`) */
  timing: boolean;
  /** recommended work is cut to fit this many minutes; required work never is */
  budgetMin?: number;
  /** its long jobs may be stopped for more urgent work and continued */
  preemptible: boolean;
  /** at most this many items in one job */
  maxItems?: number;
}

// ------------------------------------------------------------------ families that are not suites

/** what a family that is not a suite declares (a campaign, a timing family, a proposed one) */
export interface FamilyDecl {
  name: string;
  /** the dimensions other than the architecture (`engine=native`) */
  variant?: string;
  what: string;
  arch: Arch[];
  /** cores a job of it keeps busy (0: none of the gate's, a timed run's reserved CPU) */
  jobs: number;
  /** wall time of all its items, on the reference host */
  minutes: number;
  timeout: number;
  /** its items: a list, or `prefix` 1 … `count` (a campaign's seeds) */
  items: string[] | { prefix: string; count: number };
  /** the workspaces it reads, and what beyond them (inputs.ts) */
  workspaces: string[];
  inputs?: InputDecl;
  /** host data (`data:NAME` under the third-party directory), exclusive resources (`board:p4`) and a timing slot (`timing`) it needs */
  needs?: string[];
  engine?: string;
}

/** a campaign: long fuzzing, run once at `pr` when the change reaches its workspaces (the event's `campaigns`) */
export interface Campaign extends FamilyDecl {
  /** its runner, run in the tree's root with GATED_ITEMS; absent: it has none yet, and is planned but not submitted */
  argv?: string[];
  /** at most this many items in one job */
  maxItems?: number;
}

/** a timed run (the `timing` event, CTK-043): a request is a build, once, on the gate's cores, then one measure job per
 * item, each on a timing slot of the host (Host.timing). `{label}`, `{commit}`, `{tree}` (the request's tree) are
 * replaced in every command, and an element `{args}` becomes the arguments after `--` */
export interface Timing extends FamilyDecl {
  /** the measure command, run once per item in the tree's root on a timing slot; `{item}` is the item */
  argv: string[];
  /** run by the client in the worktree before it submits: its output's lines are the items (absent: the `items`) */
  list?: string[];
  /** run once per request before any item, as a job of `jobs` cores with no timing slot (absent: no build) */
  build?: { argv: string[]; jobs: number; minutes: number; timeout: number };
  /** where its results are on the server's host, and where the client copies them */
  results?: { dir: string; files: string[]; to: string };
}

/** a family the design wants and nothing runs yet (the simulation's scenarios use it): never planned */
export interface Proposal extends FamilyDecl {
  why: string;
}

/** data a suite's job fetches into its tree before it runs (Suite.fetch): a command of the repository, in its root */
export interface Fetch {
  name: string;
  what: string;
  argv: string[];
  /** its timeout in minutes (default 10) */
  timeout?: number;
  /** where its data is under the host's third-party directory, when that is not its name: what a submission looks
   * for to say whether any host has the data yet (default: the name) */
  dir?: string;
}

/** where gated runs (src/deploy.ts): the server's host, the hosts it schedules on, those whose executors it starts over
 * ssh, its directory there (app/, state/, the socket) and the socket's absolute path for ssh's -L */
export interface ServerConfig {
  host: string;
  hosts: string[];
  sshHosts: string[];
  dir: string;
  socket: string;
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
  /** an enforced run: the files of the tree it tried to read outside its declared inputs */
  outside?: string[];
  /** an enforced run: where it ran (its copy of its inputs), and how many files that holds */
  enforced?: { files: number; traced: boolean };
}

export interface Verdict {
  suite: string;
  host: string;
  /** the full record key, or the suite's name for a verdict on the job itself */
  key: string;
  ok: boolean;
  /** why it failed, or what it passed with */
  message: string;
}
