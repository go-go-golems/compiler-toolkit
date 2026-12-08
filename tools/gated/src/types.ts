// types.ts — gated's data: hosts, what a requester asks for, the jobs the scheduler makes of it, and what it reports.

export type Arch = 'x64' | 'arm64';

/** required: must pass. recommended: fills a budget, and a failure still fails. diagnostic: never changes a verdict */
export type Strength = 'required' | 'recommended' | 'diagnostic';

/** what a request is for; the policy ranks these (policy.ts) */
export type EventClass = 'timing' | 'test' | 'checkpoint' | 'integrate' | 'pr' | 'sweep' | 'campaign';

export type Outcome = 'pass' | 'fail';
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
  /** what only so many jobs may hold at once: `{ timing: 1, 'board:p4': 1 }` */
  exclusive?: Record<string, number>;
  /** under a slots policy: how many requests may use the host at once (default 1) */
  slots?: number;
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
  /** host data or exclusive resources a job needs */
  needs?: string[];
  /** at most this many items in one job (a sweep is cut into pieces that can be placed, shared and preempted) */
  maxItems?: number;
  /** a job of it may be stopped for more urgent work; the items it finished are kept */
  preemptible?: boolean;
  /** a name other demands of the request use in `after` */
  label?: string;
  /** labels of demands whose jobs must end first; if one of them fails, this one is not run */
  after?: string[];
}

export interface RequestSpec {
  /** who asks: an agent's name, or `user` */
  requester: string;
  task: string;
  event: EventClass;
  /** the snapshot the jobs run in */
  tree: string;
  demands: Demand[];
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
  blockKind?: 'cores' | 'resource' | 'host' | 'budget' | 'slot';
  /** it, or a job it continues, had a failure or could not finish: jobs waiting on it are not run */
  bad?: boolean;
  /** why it is being stopped */
  stopReason?: 'timeout' | 'preempted' | 'unneeded';
  preemptAsked?: boolean;
  /** how often it, and the jobs it continues, were stopped for more urgent work */
  preemptions?: number;
  replacedBy?: string;
}

/** how a job ended, as an executor reports it */
export interface JobEnd {
  /** done: it ran to its end. stopped: the scheduler asked (see Job.stopReason). infra: it could not run. lost: its host went away */
  kind: 'done' | 'stopped' | 'infra' | 'lost';
  /** the items it has an outcome for (all of them when done; those finished before a stop) */
  results: Record<string, Outcome>;
  error?: string;
  /** how long its own work took, without the wait for its tree and node_modules; default: since it was started */
  ms?: number;
}

export type Action = { type: 'start'; job: Job; host: string } | { type: 'kill'; job: string; host: string; reason: string };

/** an item proven to pass: by which job, when, on which tree */
export interface Proof {
  job: string;
  at: number;
  tree: string;
}

export interface ItemResult {
  outcome: ItemOutcome;
  /** cache: evidence existed. shared: a job made for another request proved it. run: a job made for this one did */
  via: 'cache' | 'shared' | 'run';
  job?: string;
  note?: string;
}

export interface Failure {
  family: string;
  variant: string;
  arch: Arch;
  item: string;
  outcome: ItemOutcome;
  note?: string;
}

export interface RequestView {
  id: string;
  requester: string;
  task: string;
  event: EventClass;
  tree: string;
  state: 'active' | 'done' | 'superseded' | 'cancelled';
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

/** one item of a request and what became of it (Scheduler.ledger) */
export interface LedgerLine {
  family: string;
  variant: string;
  arch: Arch;
  item: string;
  strength: Strength;
  outcome: ItemOutcome | 'pending' | 'deferred';
  via?: ItemResult['via'];
  note?: string;
}

export interface LogLine {
  at: number;
  kind: string;
  text: string;
}
