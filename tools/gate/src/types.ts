// types.ts — gated's data: hosts, what a requester asks for, the jobs the scheduler makes of it, and what it reports.

import type { Resolved } from '../inputs.ts';
import type { Fetch, Suite } from '../types.ts';

export type Arch = 'x64' | 'arm64';

/** required: must pass. recommended: fills a budget, and a failure still fails. diagnostic: never changes a verdict */
export type Strength = 'required' | 'recommended' | 'diagnostic';

/** what a request is for; the policy ranks these (policy.ts) */
export type EventClass = 'timing' | 'test' | 'checkpoint' | 'integrate' | 'pr' | 'sweep' | 'campaign';

export type Outcome = 'pass' | 'fail';
/** an item's end as an executor reports it: a runner's `timeout`, `error` and `not-run` (ctk-records/2) are kept as
 * they are; `skip` (the item does not apply there) arrives as `pass` */
export type ItemEnd = Outcome | 'timeout' | 'error' | 'not-run';
/** an item as a request sees it: flaky failed and then passed on the same inputs; error and not-run are not verdicts
 * on the code (the job could not run it) */
export type ItemOutcome = Outcome | 'flaky' | 'timeout' | 'error' | 'not-run';

export interface HostSpec {
  name: string;
  arch: Arch;
  /** whole cores jobs may use */
  cores: number;
  /** what is on the host and any number of jobs may read: `data:gcc-torture`, `data:gb-roms` */
  data?: string[];
  /** what only so many jobs may hold at once: `{ 'board:p4': 1 }` */
  exclusive?: Record<string, number>;
  /** under a slots policy: how many requests may use the host at once (default 1) */
  slots?: number;
  /** while a job holds `timing` here, other work is capped at this many cores and no memory-heavy job is admitted
   * (design §6.4; absent: no cap) */
  quietCores?: number;
  /** its timing slots (CTK-043): the timing CPUs by L3 group. A job that needs `timing` holds one slot while it runs;
   * a group is held while any of its slots is, and takes `holds` cores from the host's capacity then. The first `firm`
   * groups are taken whenever a timed job is first in the queue (the host quiets for it); the others are elastic: taken
   * only while no other job of the host's architecture waits and the hold fits beside the host's work */
  timing?: { groups: number[][]; firm: number; holds: number };
  /** hardware threads per core (2 where a core is a CPU and its SMT sibling): measured threads are charged as
   * threads / threadsPerCore cores (CTK-040 design §3.1). Absent: 1 */
  threadsPerCore?: number;
}

/** one thing a request wants proven: some items of a check family, on one architecture, for one set of inputs */
export interface Demand {
  /** `corpus/torture`, `test/apps/c`, `spec/native` */
  family: string;
  /** the dimensions other than the architecture, canonical: `engine=native`, `checks=on` */
  variant: string;
  arch: Arch;
  items: string[];
  /** the fingerprint of the check's declared inputs on the request's tree: equal fingerprints are the same work */
  inputs: string;
  strength: Strength;
  /** cores a job of it keeps busy */
  cores: number;
  /** a job's estimated wall time: fixedMs + perItemMs for each item */
  fixedMs: number;
  perItemMs: number;
  timeoutMs: number;
  /** host data, exclusive resources, or `timing` (a timing slot) a job needs */
  needs?: string[];
  /** at most this many items in one job (a sweep is cut into pieces that can be placed, shared and preempted) */
  maxItems?: number;
  /** a job of it may be stopped for more urgent work; the items it finished are kept */
  preemptible?: boolean;
  /** a name other demands of the request use in `after` */
  label?: string;
  /** labels of demands whose jobs must end first; if one of them fails, this one is not run */
  after?: string[];
  /** the tools/gate suite a job of it runs (absent: a family without a runner, as in the simulation) */
  suite?: string;
  /** its items are the suite's name until listed on a host: the server lists them before it submits (the suite's
   * `list`) */
  itemize?: boolean;
  /** an itemized demand of a preemptible event: preemptible once its listing gives it more than one item */
  preemptibleListed?: boolean;
  /** what its job runs: the configuration the client loaded, resolved (the executor and the job never read a .gate.d/) */
  run?: JobRun;
  /** what the job is given beyond its items (a timed run's command); part of what makes two jobs the same work */
  params?: Record<string, string>;
  /** it uses much memory (the xz and MicroPython round trips, the torture corpus): not admitted beside a timed run */
  /** elastic (CTK-041): the most workers a job of it may be granted (its `cores` is the least) */
  upTo?: number;
  /** elastic while running: its items run in runner processes of at most this many items, as many as the grant */
  batch?: number;
  memoryHeavy?: boolean;
  /** why the planner chose it (its event row's `why`, the event's campaigns, its timed run): shown, not part of the
   * work */
  why?: string;
}

/** what a job needs to run on a host, as the client's configuration resolved it (CTK-029 design-doc/02 §5): the job
 * file carries it (hostd.ts, job.ts), so that neither the executor nor the job reads the tree's .gate.d/ */
export interface JobRun {
  /** where the gate is in the tree (`tools/gate`): the job runs the tree's own `agent.ts --job` */
  tool: string;
  /** the suite, as the configuration declared it (absent: a command of its own, a timed run) */
  suite?: Suite;
  /** its declared inputs, resolved: an enforced job's copy holds these files */
  inputs?: Resolved;
  /** the data it fetches into the tree first */
  fetch?: Fetch[];
}

/** the configuration a request was planned with: its files' names and hashes (the content stays with the client;
 * `status` and the server's log name them) */
export interface ConfigStamp {
  hash: string;
  files: { name: string; local: boolean; sha256: string }[];
}

export interface RequestSpec {
  /** who asks: an agent's name, or `user` */
  requester: string;
  task: string;
  event: EventClass;
  /** the snapshot the jobs run in */
  tree: string;
  demands: Demand[];
  /** the configuration (.gate.d/) it was planned with */
  config?: ConfigStamp;
  /** recommended work must end within this long of the submission; what does not fit is deferred */
  budgetMs?: number;
  /** report what is known after this long (the request stays active and reports again at its end) */
  deadlineMs?: number;
  /** end the request at its first failure and free what only it was waiting for */
  stopOnFail?: boolean;
  /** run a failed item once more before calling it a failure: a pass then is `flaky`, never a pass */
  confirmFailures?: boolean;
  /** replace this requester's unfinished request for the same task and event (default: true) */
  supersede?: boolean;
  /** how many requests' worth it stands for among equal ranks (default 1): an `integrate` of three parts is 3. Fair
   * queueing orders equal start tags by work / weight (Smith's rule: the least weighted completion time) */
  weight?: number;
  /** the gate code the server that took it runs (code.ts gateCode of its copy): set by the server at submission, never
   * by the client; absent under --here and on a server from before CTK-033 B4 */
  serverCode?: string;
  /** where the client planned it (CTK-033 B5): the tree is its hash; this is the commit, branch and worktree it came
   * from, as the client says. Absent on a request from before */
  source?: RequestSource;
  /** what `--suites` (only these of the plan), `--also` (these too) and `--arch` (only this architecture, CTK-044) asked
   * for, as the client says (CTK-035): a request sent with `--suites` or `--arch` ran part of its event's plan */
  selection?: { changed?: string[]; suites?: string[]; also?: string[]; arch?: Arch };
  /** the command it was sent by, as the client says (CTK-035): its event (`pr` for a pr's campaign requests too), how
   * many requests it sent, and the id of its first (absent on the first itself). `status --head` counts the event only
   * when every request of the submission passed, as the command's own exit status does */
  submission?: Submission;
}

/** one command's requests: `event` is the command's, `size` how many it sent, `first` the first one's id */
export interface Submission {
  event: EventClass;
  size: number;
  first?: string;
}

/** a request's origin, as its client describes it */
export interface RequestSource {
  /** the HEAD commit, abbreviated */
  head: string;
  /** the tree has changes HEAD does not (the tree submitted is HEAD plus the worktree's changes) */
  dirty: boolean;
  /** the checked-out branch, or null (a detached HEAD) */
  branch: string | null;
  /** the worktree's absolute path on the client's machine */
  worktree: string;
}

export interface Policy {
  /** lower runs first */
  rank: Record<EventClass, number>;
  /** each agingMs a job waits raises it one rank (0: never), so no class starves */
  agingMs: number;
  /** fair: among equal ranks, start-time fair queueing over requests (the shorter request first among equals; a
   * requester's next request queues behind others'). fifo: by submission */
  order: 'fair' | 'fifo';
  /** a requester's recorded use halves every this long (for reports; the order does not read it) */
  halfLifeMs: number;
  weights: Record<string, number>;
  /** EASY backfilling: the first job that cannot start reserves its start; later jobs run only if they do not delay it */
  backfill: boolean;
  /** a job of rank forRankAtMost or better that has waited afterMs for cores stops preemptible jobs of rank
   * victimsRankAtLeast or worse (and worse than its own): the lowest ranks first, then the least often stopped, then
   * the latest started. What a stopped job had finished is kept; a new job takes the rest */
  preempt: { enabled: boolean; forRankAtMost: number; victimsRankAtLeast: number; afterMs: number };
  /** work less urgent than forRankAtMost leaves this share of each host's cores free, so an agent waiting on an
   * answer does not wait behind long jobs. Preemptible work of rank fillRankAtLeast or worse may use them: it can be
   * stopped at once. windowMs > 0: only while an urgent request arrived within that long. share 0: never */
  headroom: { share: number; forRankAtMost: number; windowMs: number; fillRankAtLeast: number };
  /** what makes two jobs the same work: the check's declared inputs, or the whole tree (today's cache key). A demand
   * whose fingerprint misses a part (ends in `?`: data without a pin, a toolchain not known) is keyed by tree either way */
  keyBy: 'inputs' | 'tree';
  /** evidence from another tree is checked: a request of one of `events` re-runs this share of the required items it
   * would take from another tree's evidence (at least one), chosen at random; a re-run that does not pass fails the
   * request, is reported (RequestView.audit), and the evidence of that work is dropped. share 0: no audit */
  audit: { share: number; events: EventClass[] };
  /** evidence older than this is not used (0: no limit) */
  evidenceMaxAgeMs: number;
  /** a request attaches to queued or running jobs that cover its items */
  attachInFlight: boolean;
  /** evidence is kept and reused per item; false: only when every item of a demand is known (suite-level, as today) */
  itemEvidence: boolean;
  /** false: one pool of cores per host. true: a host takes as many requests at once as it has slots, each free to
   * use every core (today's flock slots) */
  slots: boolean;
  /** a job that could not run (host lost, infrastructure error) is queued again this many times */
  maxInfraRetries: number;
  /** a job that timed out runs once more with twice the time */
  retryTimeout: boolean;
  /** at most this many failed items of a job are confirmed */
  confirmMax: number;
  /** a host with this many infrastructure failures in a row takes no jobs for drainMs, then one job as a probe */
  suspectAfter: number;
  drainMs: number;
  /** a probe that has run this long without an infrastructure failure shows the host is well */
  probeMs: number;
  /** recommended work is planned into this share of a budget */
  budgetFill: number;
  /** admission by measured use (CTK-040): a job is charged `margin` × its family's measured threads at its bursts,
   * between `minCharge` and its width; memory is planned against `memShare` of the host's and `memReserveKb` stays
   * free; CPU pressure (the run-queue wait on the gate's CPUs, CTK-044) above `pressureHigh` pauses the overcommit on a
   * host until below `pressureLow` */
  overcommit: { enabled: boolean; margin: number; minCharge: number; memShare: number; memReserveKb: number; pressureHigh: number; pressureLow: number };
}

export type JobState = 'queued' | 'running' | 'stopping' | 'done' | 'cancelled';

export interface Job {
  id: string;
  /** family|variant|arch|inputs (or tree): jobs with equal keys prove the same items */
  key: string;
  family: string;
  variant: string;
  arch: Arch;
  /** the tree it runs in: its first requester's */
  tree: string;
  items: string[];
  cores: number;
  fixedMs: number;
  perItemMs: number;
  timeoutMs: number;
  needs: string[];
  preemptible: boolean;
  suite?: string;
  params?: Record<string, string>;
  /** what it runs (Demand.run), from the request it was made for */
  run?: JobRun;
  /** elastic (CTK-041): the most workers it may be granted, and its batch size when it grows and shrinks while running */
  upTo?: number;
  batch?: number;
  /** the workers it was granted (its runner's `{jobs}`, or its batches at once); absent: its `cores` */
  workers?: number;
  /** the most it was granted (the job database's `workers`: its measured use is divided by it) */
  workersMost?: number;
  /** the most it may be granted again: one less than a grant under which its host came to CPU pressure (CTK-044) */
  workersCeiling?: number;
  memoryHeavy?: boolean;
  state: JobState;
  /** the request it was made for */
  createdFor: string;
  /** requests waiting for items of it, by request id and demand index */
  dependents: { request: string; demand: number }[];
  /** job ids that must end first */
  after: string[];
  queuedAt: number;
  startedAt?: number;
  endedAt?: number;
  host?: string;
  /** 1 for a first run; a retry after a lost host, an infrastructure error or a timeout counts up */
  attempt: number;
  /** hosts it failed on for reasons of their own */
  avoid: string[];
  /** it reruns the failed items of this job, to tell a failure from a flake */
  confirmOf?: string;
  /** why it is not running, as of the last scheduling pass */
  blocked?: string;
  blockKind?: 'cores' | 'resource' | 'host' | 'budget' | 'slot' | 'quiet' | 'memory';
  /** what it counts against its host's cores while it runs: its width, or less when its family was measured to use
   * less (CTK-040 design §3.1). Absent: its width */
  charge?: number;
  /** the memory it is predicted to reach, KiB (design §3.2) */
  memKb?: number;
  /** the last reason it waited, kept after it started (the dashboard's history: why it had waited) */
  lastBlock?: { kind: NonNullable<Job['blockKind']>; why: string };
  /** it, or a job it continues, had a failure or could not finish: jobs waiting on it are not run */
  bad?: boolean;
  /** why it is being stopped */
  stopReason?: 'timeout' | 'preempted' | 'unneeded';
  preemptAsked?: boolean;
  /** how often it, and the jobs it continues, were stopped for more urgent work */
  preemptions?: number;
  /** it started in the cores kept for test work, lent to its request (CTK-044 design §4.1): a waiting test may stop it
   * as it stops preemptible work, to take them back */
  borrowed?: boolean;
  replacedBy?: string;
  /** the cores it was given when it started (fewer than `cores` on a host whose capacity fell below them) */
  width?: number;
  /** a timed job: the other work on its host when it started and when it ended (design §6.4) */
  neighbours?: { start: Neighbours; end?: Neighbours };
  /** a timed job: the timing slot (CPU) it holds while it runs (CTK-043) */
  slot?: number;
}

/** what ran beside a timed job: the other jobs' cores, and the host's load average as its executor sampled it */
export interface Neighbours {
  at: number;
  cores: number;
  jobs: string[];
  load?: number[];
}

/** how a job ended, as an executor reports it */
export interface JobEnd {
  /** done: it ran to its end. stopped: the scheduler asked (see Job.stopReason). infra: it could not run, for a reason
   * of its host's (no tree, no node_modules): retried, and counted against the host. setup: it could not run, for a
   * reason in its tree (a fetch of its suite failed): its items are `error` at once, no retry, and the host is not
   * blamed (CTK-033 B2). lost: its host went away */
  kind: 'done' | 'stopped' | 'infra' | 'setup' | 'lost';
  /** the items it has an outcome for (all of them when done; those finished before a stop) */
  results: Record<string, ItemEnd>;
  error?: string;
  /** how long its own work took, without the wait for its tree and node_modules; default: since it was started */
  ms?: number;
  /** false: its passes are outcomes for the requests waiting for it, not evidence for others (it did not run
   * enforced: remote.ts); default true */
  evidence?: boolean;
  /** its runner failed as a process: the first line of its output that looks like an error (job.ts): why, when it
   * ended without the outcomes of some items (CTK-035) */
  firstError?: string;
}

export type Action = { type: 'start'; job: Job; host: string } | { type: 'kill'; job: string; host: string; reason: string } | { type: 'resize'; job: string; host: string; workers: number };

/** an item proven to pass: by which job, when, on which tree */
export interface Proof {
  job: string;
  at: number;
  tree: string;
}

/** a job ran to its end without an outcome for an item (CTK-035): how it ended (`exited 1`, `killed by SIGSEGV`), and the
 * first line of its output that looks like an error, when there is one */
export interface Unreported {
  how: string;
  line?: string;
}

export interface ItemResult {
  outcome: ItemOutcome;
  /** cache: evidence existed. shared: a job made for another request proved it. run: a job made for this one did */
  via: 'cache' | 'shared' | 'run';
  job?: string;
  note?: string;
  /** its job ended without reporting it (an `error`): the client prints such items one line per job */
  unreported?: Unreported;
}

export interface Failure {
  family: string;
  variant: string;
  arch: Arch;
  item: string;
  outcome: ItemOutcome;
  note?: string;
}

export interface Progress {
  running: number;
  queued: number;
  observed: number;
  findings: { demand: number; suite: string; arch: string; reason: string }[];
  /** Families judged by count. A failed item alone says nothing about the suite. */
  allowed: string[];
}

export interface RequestView {
  progress?: Progress;
  id: string;
  requester: string;
  task: string;
  event: EventClass;
  tree: string;
  /** the hash of the configuration it was planned with (RequestSpec.config) */
  config?: string;
  /** the gate code of the server that took it (RequestSpec.serverCode) */
  serverCode?: string;
  /** where it came from (RequestSpec.source) */
  source?: RequestSource;
  /** what --suites and --also asked for (RequestSpec.selection) */
  selection?: RequestSpec['selection'];
  /** the command it was sent with (RequestSpec.submission) */
  submission?: Submission;
  state: 'active' | 'done' | 'superseded' | 'cancelled';
  /** superseded: the request that superseded it, whose verdict stands for it (CTK-035) */
  supersededBy?: string;
  /** pass: every required and recommended item passed. fail: one failed, timed out or flaked. incomplete: none
   * failed but some could not be run. null while active */
  verdict: 'pass' | 'fail' | 'incomplete' | null;
  submittedAt: number;
  firstStartAt: number | null;
  finishedAt: number | null;
  items: { total: number; cached: number; shared: number; run: number; pending: number; deferred: number };
  /** estimated job time not spent for this request because evidence existed or another request's job was shared */
  savedMs: number;
  failures: Failure[];
  /** set on the report a deadline produced: the request is still active */
  interim?: boolean;
  /** items re-run to check another tree's evidence (Policy.audit), and those whose re-run did not pass */
  audit?: { checked: number; disagreed: Failure[] };
}

/** when a request is expected to end (Scheduler.forecast, CTK-035): the scheduler run forward on a copy of its state,
 * every job taking its estimate and every item passing, nothing new submitted */
export interface Forecast {
  /** from now to its end */
  remainingMs: number;
  /** its demands with work left whose time per item is measured (the scheduler's history) */
  measured: number;
  /** those whose time is the configuration's (no run measured yet): `family[ variant] @arch` */
  configured: string[];
  /** some of the jobs it waits for have run past their estimates */
  overrun: boolean;
}

/** a forecast, or why there is none (its jobs can start nowhere) */
export type ForecastResult = Forecast | { blocked: string };

/** one item of a request and what became of it (Scheduler.ledger) */
export interface LedgerLine {
  family: string;
  variant: string;
  arch: Arch;
  item: string;
  strength: Strength;
  outcome: ItemOutcome | 'pending' | 'deferred';
  via?: ItemResult['via'];
  /** the job that gave its outcome (or the evidence's) */
  job?: string;
  note?: string;
  /** its job ended without reporting it (ItemResult.unreported) */
  unreported?: Unreported;
}

export interface LogLine {
  at: number;
  kind: string;
  text: string;
}

/** whose requests `status` lists (CTK-033 C8): a request matches when its requester is `requester` or it came from
 * `worktree` (RequestSource); no filter: everyone's */
export interface RequestFilter {
  requester?: string;
  worktree?: string;
  /** every request on this tree, anyone's, ended or not (`status --head`, CTK-035); the others are then ignored */
  tree?: string;
  /** with requester or worktree: every ended request, not the last ten */
  every?: boolean;
}
