// scheduler.ts — gated's core: one queue for every requester, one view of every host.
//
// It is a state machine with no clock and no processes of its own. A driver (sim/sim.ts with a virtual clock,
// src/local.ts with real processes) tells it what happened, and it answers with actions:
//
//   submit(request, now)          a request's demands become results from evidence, attachments to jobs already
//                                 queued or running for the same work, and new jobs for the rest
//   schedule(now) -> Action[]     start jobs, stop jobs
//   jobEnded(job, end, now)       results become evidence and reach every request waiting for them
//   hostLost / hostBack / addHost
//   nextWake(now)                 when it needs to be asked again without anything having happened
//
// What decides the order (policy.ts): the rank of the most urgent request waiting for a job, raised as the job waits;
// then the requester with the least recent use; then submission order; a request's longest job first. The first job
// that cannot start reserves its start, and later jobs run only where they do not delay it.

import { policy as makePolicy } from './policy.ts';
import { etaText } from './render.ts';
import type { Use } from './use.ts';
import type { Action, Arch, Demand, Failure, ForecastResult, HostSpec, ItemOutcome, ItemResult, Job, JobEnd, LedgerLine, LogLine, Neighbours, Policy, Proof, RequestSpec, RequestView, Unreported } from './types.ts';

/** what a timed job needs (design §6.4, CTK-043): one of its host's timing slots, held while it runs; while one is held
 * the host's other work is capped */
export const TIMING = 'timing';
/** what a timing request's build needs: a host with timing slots (its items run there, on its build), no slot */
export const TIMING_HOST = 'timing-host';

/** a timing slot a timed job could take now: its CPU, the cores its group's hold would add (0 when the group is held
 * already), and whether its group is firm */
interface SlotChoice {
  slot: number;
  cost: number;
  firm: boolean;
}

interface HostState {
  spec: HostSpec;
  state: 'up' | 'lost';
  running: string[];
  /** exclusive resources in use */
  held: Record<string, number>;
  infraStreak: number;
  /** takes no jobs before this time; afterwards one job as a probe */
  drainedUntil: number;
  drainMs: number;
  /** when the job that probes a paused host started */
  probeAt: number;
  busyCoreMs: number;
  accountedAt: number;
  addedAt: number;
  /** under a slots policy: the requests using the host */
  slotHolders: string[];
  /** the cores it may use now, when fewer than declared: a host shared with other work (design §6.5); null: all */
  limit: number | null;
  /** why, for explain and hosts */
  limitWhy?: string;
  /** its CPU pressure and memory as its executor last reported them (CTK-040 design §3.4) */
  signals?: HostSignals;
  /** CPU pressure was high: new jobs here are charged their width until it falls (design §3.4) */
  paused: boolean;
  /** its timing lock is held: a timed run measures (CTK-040 design §3.6). Undefined: its executor does not say, and a
   * timed job keeps the host quiet from its start to its end */
  measuring?: boolean;
}

export interface HostSignals {
  /** the share of the last sample's interval in which work waited on a run queue of the gate's CPUs, per CPU (CTK-044
   * design §5.2): what pauses the overcommit; null: not available */
  cpuWait: number | null;
  /** the host's PSI (`some avg10`): any task waiting on any CPU, the gate's or not; shown and recorded, not acted on */
  cpuSome?: number | null;
  memTotalKb?: number;
  memAvailKb?: number;
  at: number;
}

interface DemandState {
  spec: Demand;
  key: string;
  results: Map<string, ItemResult>;
  /** item -> the job that will give its outcome */
  awaiting: Map<string, string>;
  /** recommended items left out for the budget */
  deferred: string[];
  savedMs: number;
  /** items re-run to check another tree's evidence (Policy.audit): item -> the proof it checks */
  audits?: Map<string, Proof>;
}

interface RequestState {
  id: string;
  spec: RequestSpec;
  submittedAt: number;
  firstStartAt: number | null;
  finishedAt: number | null;
  state: RequestView['state'];
  verdict: RequestView['verdict'];
  demands: DemandState[];
  budgetExpired: boolean;
  deadlineReported: boolean;
  /** its place among requests of equal rank: a start tag of fair queueing (see Scheduler.tagFor) */
  tag: number;
  /** the core-milliseconds its own jobs were expected to take when it was submitted */
  work: number;
  /** the requests it superseded when it was submitted (the server's submit notes name them, CTK-033 C2) */
  supersedes?: string[];
  /** the request that superseded it (CTK-035): its verdict is that one's */
  supersededBy?: string;
}

interface Reservation {
  job: string;
  host: string;
  /** when the reserved job is expected to start */
  at: number;
  /** cores free then beyond what it needs */
  extra: number;
}

export interface Stats {
  jobsStarted: number;
  jobsCancelled: number;
  preemptions: number;
  retries: number;
  lost: number;
  infra: number;
  timeouts: number;
  confirmations: number;
  superseded: number;
  drains: number;
  /** items re-run by the audit, and those whose re-run did not pass */
  audited: number;
  disagreements: number;
}

const estimateOf = (j: Pick<Job, 'fixedMs' | 'perItemMs' | 'items'>): number => j.fixedMs + j.perItemMs * j.items.length;
const seconds = (ms: number): string => (ms < 90_000 ? `${Math.round(ms / 1000)} s` : `${(ms / 60_000).toFixed(1)} min`);
const pct = (x: number): string => `${Math.round(x * 100)} %`;
const num = (x: number): string => String(Math.round(x * 100) / 100);
const gib = (kb: number): string => `${(kb / 1024 / 1024).toFixed(1)} GiB`;

export class Scheduler {
  policy: Policy;
  hosts = new Map<string, HostState>();
  requests = new Map<string, RequestState>();
  jobs = new Map<string, Job>();
  /** key -> item -> the job that proved it, when, on which tree (passes only) */
  evidence = new Map<string, Map<string, Proof>>();
  /** the audit's sample (Policy.audit); a seeded one makes a scenario repeatable */
  random: () => number = Math.random;
  /** `key#item`: failed and then passed on the same inputs */
  flaky = new Set<string>();
  /** a requester's decayed core-milliseconds */
  usage = new Map<string, { v: number; at: number }>();
  /** observed time per item, by family|variant|arch */
  history = new Map<string, { perItemMs: number; n: number }>();
  stats: Stats = { jobsStarted: 0, jobsCancelled: 0, preemptions: 0, retries: 0, lost: 0, infra: 0, timeouts: 0, confirmations: 0, superseded: 0, drains: 0, audited: 0, disagreements: 0 };
  log: LogLine[] = [];
  /** fair queueing: the start tag of the request being served, and each requester's finish tag */
  vtime = 0;
  finishTag = new Map<string, number>();
  /** when a request of an urgent rank last asked for an architecture */
  lastUrgent = new Map<Arch, number>();
  seq = 0;
  private outbox: Action[] = [];
  /** what a family was measured to use on a host (use.ts): the driver's model; null, or no figure, charges the width */
  use: ((family: string, variant: string, host: string) => Use | undefined) | null = null;
  /** a request reached its end, or its deadline (view.interim) */
  onReport: ((view: RequestView) => void) | null = null;

  constructor(hosts: HostSpec[], over: Partial<Policy> = {}, now = 0) {
    this.policy = makePolicy(over);
    for (const h of hosts) this.addHost(h, now);
  }

  // ---------------------------------------------------------------- hosts

  addHost(spec: HostSpec, now: number): void {
    this.hosts.set(spec.name, { spec, state: 'up', running: [], held: {}, infraStreak: 0, drainedUntil: 0, drainMs: this.policy.drainMs, probeAt: 0, busyCoreMs: 0, accountedAt: now, addedAt: now, slotHolders: [], limit: null, paused: false });
    this.note(now, 'host', `${spec.name} joined: ${spec.arch}, ${spec.cores} cores`);
  }

  hostLost(name: string, now: number): void {
    const h = this.host(name);
    if (h.state === 'lost') return;
    this.account(h, now);
    h.state = 'lost';
    this.note(now, 'host', `${name} lost with ${h.running.length} jobs running`);
    for (const id of [...h.running]) this.jobEnded(id, { kind: 'lost', results: {}, error: `${name} was lost` }, now);
  }

  hostBack(name: string, now: number): void {
    const h = this.host(name);
    if (h.state === 'up') return;
    h.state = 'up';
    h.accountedAt = now;
    this.note(now, 'host', `${name} is back`);
  }

  /** the cores a host may use from now on, when it is shared with other work and that work grows or shrinks (design
   * §6.5: bling). Running jobs keep their cores; only what starts next sees the new capacity. null: all it declares */
  setCapacity(name: string, cores: number | null, now: number, why?: string): void {
    const h = this.host(name);
    const limit = cores === null ? null : Math.max(0, Math.min(h.spec.cores, Math.floor(cores)));
    if (limit === h.limit) return;
    this.account(h, now);
    h.limit = limit === h.spec.cores ? null : limit;
    h.limitWhy = h.limit === null ? undefined : why;
    this.note(now, 'host', `${name} may use ${limit ?? h.spec.cores} of its ${h.spec.cores} cores${why ? ` (${why})` : ''}`);
  }

  /** the cores a host may use now */
  capacity(name: string): number {
    const h = this.host(name);
    return this.cap(h);
  }

  /** the cores the timing groups held on a host take from its capacity now (CTK-042, CTK-043) */
  held(name: string): number {
    return this.holds(this.host(name));
  }

  /** the timing slots in use on a host: CPU -> the timed job on it. A running timed job without a slot (restored from a
   * scheduler before CTK-043) is put on the first free one, as the tree's timed.sh takes the first free lock */
  slotsInUse(name: string): Map<number, string> {
    return this.slotUse(this.host(name));
  }

  private slotUse(h: HostState): Map<number, string> {
    const used = new Map<number, string>();
    const t = h.spec.timing;
    if (!t) return used;
    const timed = h.running.map(id => this.jobs.get(id)!).filter(x => x.needs.includes(TIMING));
    for (const x of timed) if (x.slot !== undefined) used.set(x.slot, x.id);
    for (const x of timed)
      if (x.slot === undefined) {
        const free = t.groups.flat().find(c => !used.has(c));
        if (free !== undefined) used.set(free, x.id);
      }
    return used;
  }

  /** the timing groups held on a host: those with a slot in use */
  private groupsHeld(h: HostState, used = this.slotUse(h)): number[] {
    return (h.spec.timing?.groups ?? []).flatMap((g, i) => (g.some(c => used.has(c)) ? [i] : []));
  }

  private holds(h: HostState): number {
    return h.spec.timing?.holds ? this.groupsHeld(h).length * h.spec.timing.holds : 0;
  }

  /** what other work may use: the host's cores, its limit, less what the held timing groups take (CTK-042) */
  private cap(h: HostState): number {
    return Math.max(0, Math.min(h.spec.cores, h.limit ?? h.spec.cores) - this.holds(h));
  }

  /** the cores other work keeps to beside timed jobs: quietCores, and the capacity the held groups leave; a timed job
   * about to start counts the hold its slot adds (`adds`) */
  private quietCap(h: HostState, adds: number): number {
    return Math.min(h.spec.quietCores!, this.cap(h) - adds);
  }

  /** the slot a timed job would take on a host now, or why there is none (CTK-043 design §3.3): a free slot in a group
   * held already (no cores), else one of a firm group, else one of an elastic group while it is open */
  private slotFor(j: Job, h: HostState): SlotChoice | string {
    const t = h.spec.timing!;
    const used = this.slotUse(h);
    const held = new Set(this.groupsHeld(h, used));
    const free = (gi: number) => t.groups[gi]!.filter(c => !used.has(c));
    for (const gi of held) {
      const c = free(gi)[0];
      if (c !== undefined) return { slot: c, cost: 0, firm: gi < t.firm };
    }
    for (let gi = 0; gi < t.firm; gi++) if (!held.has(gi)) return { slot: t.groups[gi]![0]!, cost: t.holds, firm: true };
    let closed = '';
    for (let gi = t.firm; gi < t.groups.length; gi++) {
      if (held.has(gi)) continue;
      const why = this.elasticClosed(j, h, t.holds);
      if (!why) return { slot: t.groups[gi]![0]!, cost: t.holds, firm: false };
      closed = why;
      break;
    }
    const inUse = [...used].map(([c, id]) => `${c}: ${id}`).join(', ');
    const elastic = t.groups.slice(t.firm).flat();
    return `timing on ${h.spec.name}: every open slot is in use (${inUse})${closed ? `; ${elastic.join(', ')} ${elastic.length > 1 ? 'are' : 'is'} elastic and closed: ${closed}` : ''}`;
  }

  /** why an elastic timing group may not be taken on a host now, or '' (CTK-043 design §3.3): it is taken only while no
   * other job of the host's architecture waits, the host is not paused, nothing memory-heavy runs there, and its hold
   * fits beside the host's work (its charge, and its given cores, which the quiet rule counts) with the share kept for
   * test work, so that nothing is stopped or quieted for it */
  private elasticClosed(j: Job, h: HostState, holds: number): string {
    for (const x of this.jobs.values())
      if (x.state === 'queued' && x !== j && x.arch === h.spec.arch && !x.needs.includes(TIMING) && this.depsReady(x) && x.needs.every(n => this.has(h, n))) return `${x.id} ${x.family} waits`;
    if (h.paused) return `CPU pressure on ${h.spec.name}`;
    const heavy = h.running.find(id => this.jobs.get(id)!.memoryHeavy);
    if (heavy) return `memory-heavy ${heavy} runs`;
    const keep = Math.floor(h.spec.cores * this.policy.headroom.share);
    const cap = this.cap(h);
    const busy = Math.max(this.busy(h), this.declared(h));
    if (busy + holds + keep > Math.min(cap, h.spec.quietCores ?? cap)) return `${num(busy)} of ${cap} cores in use, a group holds ${holds}${keep ? ` and ${keep} stay free` : ''}`;
    return '';
  }

  /** a paused host ran a job: it takes jobs again */
  private well(h: HostState, now: number): void {
    if (h.drainedUntil) this.note(now, 'host', `${h.spec.name} takes jobs again: its probe ran`);
    h.infraStreak = 0;
    h.drainedUntil = 0;
    h.probeAt = 0;
    h.drainMs = this.policy.drainMs;
  }

  private host(name: string): HostState {
    const h = this.hosts.get(name);
    if (!h) throw new Error(`no host ${name} (${[...this.hosts.keys()].join(', ')})`);
    return h;
  }

  /** the cores the host's running jobs are charged (CTK-040): what admission counts */
  private busy(h: HostState): number {
    let n = 0;
    for (const id of h.running) n += this.chargeOf(this.jobs.get(id)!, h);
    return n;
  }

  /** the cores the host's running jobs were given: what the quiet rule beside a timed run counts */
  private declared(h: HostState): number {
    let n = 0;
    for (const id of h.running) n += this.widthOf(this.jobs.get(id)!, h);
    return n;
  }

  private widthOf(j: Job, h: HostState): number {
    return j.width ?? Math.min(j.cores, h.spec.cores);
  }

  private chargeOf(j: Job, h: HostState): number {
    return j.charge ?? this.widthOf(j, h);
  }

  // ---------------------------------------------------------------- measured use (CTK-040)

  /** a host's CPU pressure and memory, from its executor's load sample: the run-queue wait on the gate's CPUs above the
   * policy's high mark pauses the overcommit there, below its low mark resumes it (hysteresis) */
  setSignals(name: string, s: Omit<HostSignals, 'at'>, now: number): void {
    const h = this.hosts.get(name);
    if (!h) return;
    h.signals = { ...s, at: now };
    const o = this.policy.overcommit;
    if (s.cpuWait === null) return;
    if (!h.paused && s.cpuWait >= o.pressureHigh) {
      h.paused = true;
      this.note(now, 'host', `${name}: CPU wait ${pct(s.cpuWait)} on the gate's CPUs, new jobs are charged their width until it is below ${pct(o.pressureLow)}`);
    } else if (h.paused && s.cpuWait <= o.pressureLow) {
      h.paused = false;
      this.note(now, 'host', `${name}: CPU wait ${pct(s.cpuWait)} on the gate's CPUs, new jobs are charged what they were measured to use`);
    }
  }

  /** whether a host's timing lock is held (its executor reports each change): the quiet rule follows the measurement,
   * not the whole timed job (CTK-040 design §3.6) */
  setMeasuring(name: string, held: boolean, now: number): void {
    const h = this.hosts.get(name);
    if (!h || h.measuring === held) return;
    const was = h.measuring;
    h.measuring = held;
    const timed = h.running.find(id => this.jobs.get(id)!.needs.includes(TIMING));
    if (was !== undefined || held) this.note(now, 'host', held ? `${name}: the timing lock is held${timed ? ` (${timed} measures)` : ''}: memory-heavy work stops there` : `${name}: the timing lock is free${timed ? ` (${timed} builds or ends)` : ''}`);
  }

  /** the memory the host's jobs may plan to use, KiB; null while the host has not reported its memory */
  private memBudget(h: HostState): number | null {
    const t = h.signals?.memTotalKb;
    return t ? Math.round(this.policy.overcommit.memShare * t) : null;
  }

  /** what a job would count on a host: its charge in cores (design §3.1), its predicted memory (§3.2), and whether the
   * charge comes from a measurement */
  predict(j: Job, h: HostState, width: number, workers = j.state === 'running' ? (j.workers ?? j.cores) : j.cores): { charge: number; memKb?: number; measured: boolean } {
    const o = this.policy.overcommit;
    const u = o.enabled ? this.use?.(j.family, j.variant, h.spec.name) : undefined;
    // the model's figures are for `u.workers` workers (per worker, CTK-041 design §4.2), or for the job's cores
    const n = Math.max(1, workers) / Math.max(1, u?.workers ?? j.cores);
    // what the family was measured to use here, in cores: it may exceed the width (a runner that sizes itself from the
    // CPUs it sees uses more than it was given once jobs float, design §3.1), never the host
    const m = u?.threads !== undefined ? Math.min(h.spec.cores, Math.max(o.minCharge, Math.round(((o.margin * u.threads * n) / (h.spec.threadsPerCore ?? 1)) * 100) / 100)) : undefined;
    const timed = j.needs.includes(TIMING);
    // a paused or quiet host does not overcommit, and never charges less than a job was measured to use
    const charge = m === undefined || timed ? width : h.paused || this.quiet.has(h.spec.name) ? Math.max(width, m) : m;
    const measured = charge !== width;
    const budget = this.memBudget(h);
    const memKb = u?.memKb !== undefined ? Math.round(o.margin * u.memKb * n) : budget !== null ? Math.round((budget / h.spec.cores) * width) : undefined;
    return { charge, ...(memKb !== undefined ? { memKb } : {}), measured };
  }

  /** whether a job may be granted workers beyond its least on a host now: overcommit on, the host neither paused nor
   * quiet for a timed run (or building for one), and no other job of its architecture queued and ready (CTK-041 §4.1) */
  private extrasAllowed(j: Job, h: HostState): boolean {
    if (!this.policy.overcommit.enabled || h.paused || this.quiet.has(h.spec.name) || this.preparing.has(h.spec.name)) return false;
    for (const x of this.jobs.values()) if (x !== j && x.state === 'queued' && x.arch === h.spec.arch && this.depsReady(x)) return false;
    return true;
  }

  /** the most workers a job may be granted on a host (CTK-JS-010): its suite's `upTo`, no more than the batches its
   * items make (a worker runs one batch at a time), nor than the cores the host may use now */
  private most(j: Job, h: HostState): number {
    const batches = j.batch ? Math.ceil(j.items.length / j.batch) : Infinity;
    return Math.max(j.cores, Math.min(j.upTo ?? j.cores, batches, this.cap(h), j.workersCeiling ?? Infinity));
  }

  /** a running job's grant changes: its charge and memory follow, and the executor is told (CTK-041 design §4.3) */
  private regrant(x: Job, h: HostState, workers: number): void {
    const p = this.predict(x, h, Math.min(workers, this.cap(h)), workers);
    x.workers = workers;
    x.workersMost = Math.max(x.workersMost ?? 0, workers);
    x.width = Math.min(workers, this.cap(h));
    x.charge = p.charge;
    if (p.memKb !== undefined) x.memKb = p.memKb;
    this.outbox.push({ type: 'resize', job: x.id, host: h.spec.name, workers });
  }

  /** grow batched elastic jobs into capacity no waiting job can start on, or take their extras back for a waiting job
   * that then fits (CTK-041, CTK-044 design §4.2); true when something was taken back (the queue is tried again) */
  private resize(now: number): boolean {
    let shrunk = false;
    // each request's jobs still to end: an elastic job that is its request's last grows first
    let active: Map<string, number> | null = null;
    for (const h of this.hosts.values()) {
      if (h.state !== 'up') continue;
      const elastic = h.running.map(id => this.jobs.get(id)!).filter(x => x.state === 'running' && x.batch && x.upTo && x.upTo > x.cores);
      if (!elastic.length) continue;
      const extras = (x: Job) => (x.workers ?? x.cores) - x.cores;
      const name = h.spec.name;
      if (!this.policy.overcommit.enabled || h.paused || this.quiet.has(name) || this.preparing.has(name)) {
        for (const x of elastic)
          if (extras(x) > 0) {
            // a grant under which its host came to CPU pressure is not granted again: it grows to one worker less
            // (CTK-044: on bling a job measured while pinned grew to all 10 CPUs, paused the host, and did so again)
            if (h.paused) x.workersCeiling = Math.max(x.cores, Math.min(x.workersCeiling ?? Infinity, (x.workers ?? x.cores) - 1));
            this.regrant(x, h, x.cores);
            this.note(now, 'job', `${x.id} back to ${x.cores} workers: ${h.paused ? 'CPU pressure' : 'a timed run'} on ${name}`);
          }
        continue;
      }
      // the jobs waiting for this host's cores or memory, most urgent first, and whether each would start if every
      // extra on the host were given back: what it needs against what the host would have then
      const want = (w: Job) => this.predict(w, h, Math.min(w.cores, this.cap(h)));
      const fits = (w: Job, p: { charge: number; memKb?: number }) => this.busy(h) + p.charge + this.headroom(h, w, p.charge, now) <= this.cap(h) && !this.memoryShort(w, h, p.memKb);
      const blocked = [...this.jobs.values()]
        .filter(x => x.state === 'queued' && x.arch === h.spec.arch && this.depsReady(x) && x.needs.every(n => this.has(h, n)) && (x.blockKind === 'cores' || x.blockKind === 'memory'))
        .sort((a, b) => this.baseRank(a) - this.baseRank(b) || a.queuedAt - b.queuedAt);
      const could = this.atLeast(elastic, h, () => blocked.filter(w => fits(w, want(w))));
      const w = could.find(x => !fits(x, want(x)));
      if (w) {
        // the first that would start gets workers back, most extras first, one at a time, until it fits by both
        const need = want(w);
        for (const x of [...elastic].sort((a, b) => extras(b) - extras(a))) {
          if (fits(w, need)) break;
          const was = { workers: x.workers ?? x.cores, charge: x.charge, memKb: x.memKb, width: x.width };
          let n = was.workers;
          while (n > x.cores && !fits(w, need)) {
            n--;
            const p = this.predict(x, h, Math.min(n, this.cap(h)), n);
            x.charge = p.charge;
            x.width = Math.min(n, this.cap(h));
            if (p.memKb !== undefined) x.memKb = p.memKb;
          }
          Object.assign(x, { charge: was.charge, memKb: was.memKb, width: was.width });
          if (n !== was.workers) {
            this.regrant(x, h, n);
            this.note(now, 'job', `${x.id} gives workers back: ${n} now, for ${w.id} waiting on ${name}`);
            shrunk = true;
          }
        }
        continue;
      }
      // a waiting job that fits already waits for something else (a reservation): what is free is kept for it
      if (could.length) continue;
      // nobody waiting could start here even with every extra back: the elastic jobs grow into what is free, one worker
      // at a time, a request's last job first, then the one with the least of its range
      if (!active) {
        active = new Map();
        for (const j of this.jobs.values()) if (j.state === 'queued' || j.state === 'running' || j.state === 'stopping') for (const d of new Set(j.dependents.map(x => x.request))) active.set(d, (active.get(d) ?? 0) + 1);
      }
      const last = (x: Job) => (x.dependents.some(d => active!.get(d.request) === 1) ? 0 : 1);
      for (;;) {
        const x = elastic.filter(e => (e.workers ?? e.cores) < this.most(e, h)).sort((a, b) => last(a) - last(b) || extras(a) / (this.most(a, h) - a.cores) - extras(b) / (this.most(b, h) - b.cores))[0];
        if (!x) break;
        const n = (x.workers ?? x.cores) + 1;
        const p = this.predict(x, h, Math.min(n, this.cap(h)), n);
        const room = this.cap(h) - (this.busy(h) - this.chargeOf(x, h)) - this.headroom(h, x, p.charge, now);
        if (p.charge > room || this.memoryShortGrowing(x, h, p.memKb)) break;
        this.regrant(x, h, n);
      }
    }
    return shrunk;
  }

  /** `f` evaluated as if every elastic job on the host ran at its least: their charges, widths and memory set to it
   * for the call, then restored */
  private atLeast<T>(elastic: Job[], h: HostState, f: () => T): T {
    const saved = elastic.map(x => ({ x, charge: x.charge, memKb: x.memKb, width: x.width }));
    for (const x of elastic) {
      const p = this.predict(x, h, Math.min(x.cores, this.cap(h)), x.cores);
      x.charge = p.charge;
      x.width = Math.min(x.cores, this.cap(h));
      if (p.memKb !== undefined) x.memKb = p.memKb;
    }
    try {
      return f();
    } finally {
      for (const s of saved) Object.assign(s.x, { charge: s.charge, memKb: s.memKb, width: s.width });
    }
  }

  /** whether a running job may grow to a predicted `memKb` on its host: the plan less its own share, plus the new one,
   * fits the budget, and the free memory less the growth keeps the reserve */
  private memoryShortGrowing(x: Job, h: HostState, memKb: number | undefined): boolean {
    const budget = this.memBudget(h);
    if (!this.policy.overcommit.enabled || memKb === undefined || budget === null) return false;
    const cur = x.memKb ?? (budget / h.spec.cores) * this.widthOf(x, h);
    if (this.memPlanned(h) - cur + memKb > budget) return true;
    const avail = h.signals?.memAvailKb;
    return avail !== undefined && avail - (memKb - cur) < this.policy.overcommit.memReserveKb;
  }

  /** the memory the host's running jobs are predicted to reach, KiB */
  private memPlanned(h: HostState): number {
    const budget = this.memBudget(h);
    let n = 0;
    for (const id of h.running) {
      const x = this.jobs.get(id)!;
      n += x.memKb ?? (budget !== null ? (budget / h.spec.cores) * this.widthOf(x, h) : 0);
    }
    return n;
  }

  /** why the job cannot have the memory it is predicted to need on the host now, or null */
  private memoryShort(j: Job, h: HostState, memKb: number | undefined): string | null {
    if (!this.policy.overcommit.enabled || memKb === undefined) return null;
    const budget = this.memBudget(h);
    if (budget === null) return null;
    const planned = this.memPlanned(h);
    if (h.running.length && planned + memKb > budget) return `waiting for memory on ${h.spec.name}: ${gib(memKb)} predicted, ${gib(planned)} of ${gib(budget)} planned`;
    const avail = h.signals?.memAvailKb;
    const reserve = this.policy.overcommit.memReserveKb;
    if (avail !== undefined && h.running.length && avail - memKb < reserve) return `waiting for memory on ${h.spec.name}: ${gib(avail)} free, ${gib(memKb)} predicted, ${gib(reserve)} kept free`;
    return null;
  }

  /** the jobs on a host other than `self`: what a timed job has beside it */
  private neighbours(h: HostState, self: string, now: number): Neighbours {
    const others = h.running.filter(x => x !== self).map(x => this.jobs.get(x)!);
    return { at: now, cores: others.reduce((n, x) => n + this.widthOf(x, h), 0), jobs: others.map(x => `${x.id} ${x.family}${x.variant ? ` ${x.variant}` : ''}`) };
  }

  private account(h: HostState, now: number): void {
    if (h.state === 'up') h.busyCoreMs += this.busy(h) * (now - h.accountedAt);
    h.accountedAt = now;
  }

  /** a host's use since it joined: core-milliseconds busy, and the share of what it had */
  utilization(name: string, now: number): { busyCoreMs: number; share: number } {
    const h = this.host(name);
    this.account(h, now);
    const had = h.spec.cores * (now - h.addedAt);
    return { busyCoreMs: h.busyCoreMs, share: had > 0 ? h.busyCoreMs / had : 0 };
  }

  // ---------------------------------------------------------------- requests

  submit(spec: RequestSpec, now: number): string {
    const id = `r${++this.seq}`;
    const r: RequestState = { id, spec, submittedAt: now, firstStartAt: null, finishedAt: null, state: 'active', verdict: null, demands: [], budgetExpired: false, deadlineReported: false, tag: 0, work: 0 };
    this.requests.set(id, r);
    const waitsFor = new Map<string, string[]>(); // a demand's label -> the jobs it waits for
    let cached = 0;
    let shared = 0;
    let made = 0;
    spec = { ...spec, demands: spec.demands.map(d => (new Set(d.items).size === d.items.length ? d : { ...d, items: [...new Set(d.items)] })) };
    r.spec = spec;
    // evidence: what is proven on each demand's key, and not too old
    const maxAge = this.policy.evidenceMaxAgeMs;
    const usable = spec.demands.map(d => {
      const proven = this.evidence.get(this.keyOf(d, spec.tree));
      const known = proven ? d.items.filter(it => proven.has(it) && (!maxAge || now - proven.get(it)!.at <= maxAge)) : [];
      return this.policy.itemEvidence || known.length === d.items.length ? known : [];
    });
    // the audit: a random share of the required items this request would take from another tree's evidence runs again
    const audit = new Map<number, Set<string>>();
    const a = this.policy.audit;
    if (a.share > 0 && a.events.includes(spec.event)) {
      const foreign = spec.demands.flatMap((d, i) =>
        d.strength !== 'required' ? [] : usable[i]!.filter(it => this.evidence.get(this.keyOf(d, spec.tree))!.get(it)!.tree !== spec.tree).map(it => [i, it] as const),
      );
      for (let n = foreign.length ? Math.max(1, Math.round(foreign.length * a.share)) : 0; n > 0; n--) {
        const [i, it] = foreign.splice(Math.floor(this.random() * foreign.length), 1)[0]!;
        if (!audit.has(i)) audit.set(i, new Set());
        audit.get(i)!.add(it);
      }
    }
    spec.demands.forEach((d, i) => {
      if (this.policy.rank[spec.event] <= this.policy.headroom.forRankAtMost) this.lastUrgent.set(d.arch, now);
      const key = this.keyOf(d, spec.tree);
      const ds: DemandState = { spec: d, key, results: new Map(), awaiting: new Map(), deferred: [], savedMs: 0 };
      r.demands.push(ds);
      // 1. evidence
      const proven = this.evidence.get(key);
      let todo = d.items;
      const checked = audit.get(i);
      const known = usable[i]!.filter(it => !checked?.has(it));
      if (checked) {
        ds.audits = new Map([...checked].map(it => [it, proven!.get(it)!]));
        this.stats.audited += checked.size;
        this.note(now, 'audit', `${id} re-runs ${checked.size} of the items of ${d.family} @${d.arch} proven on another tree (${[...new Set([...checked].map(it => proven!.get(it)!.tree))].join(', ')})`);
      }
      if (known.length) {
        const k = new Set(known);
        for (const it of known) ds.results.set(it, { outcome: 'pass', via: 'cache', job: proven!.get(it)!.job });
        todo = d.items.filter(it => !k.has(it));
        ds.savedMs += known.length * d.perItemMs + (todo.length ? 0 : d.fixedMs);
        cached += known.length;
      }
      // 2. a demand no host can ever run fails now, with the reason
      const never = todo.length ? this.unrunnable(d) : null;
      if (never) {
        for (const it of todo) ds.results.set(it, { outcome: 'error', via: 'run', note: never });
        this.note(now, 'unrunnable', `${id} ${d.family} @${d.arch}: ${never}`);
        todo = [];
      }
      // 3. jobs already queued or running for the same work
      if (todo.length && this.policy.attachInFlight) {
        const left = new Set(todo);
        const mine = this.policy.rank[spec.event];
        for (const j of [...this.jobs.values()]) {
          if (j.key !== key || j.confirmOf || (j.state !== 'queued' && j.state !== 'running')) continue;
          const common = j.items.filter(it => left.has(it));
          if (!common.length) continue;
          let target = j;
          if (mine < this.baseRank(j) && common.length < j.items.length) {
            // a more urgent request wants part of a larger job: a queued one gives that part up as a job of its
            // own; a running one is waited for only when that is about as quick as running the part again
            if (j.state === 'queued') target = this.carve(j, common);
            else if (j.startedAt! + this.estimate(j) - now > 1.5 * (d.fixedMs + common.length * this.perItem(d)) + 5_000) continue;
          }
          for (const it of common) {
            left.delete(it);
            ds.awaiting.set(it, target.id);
          }
          target.dependents.push({ request: id, demand: i });
          ds.savedMs += common.length * d.perItemMs;
          shared += common.length;
          this.note(now, 'attach', `${id} (${spec.requester}) waits for ${common.length} items of ${target.id} ${j.family} @${j.arch}, ${j.state} for ${this.requesterOf(j.createdFor)}`);
        }
        todo = todo.filter(it => left.has(it));
      }
      // 4. recommended work is cut to the budget
      if (todo.length && d.strength === 'recommended' && spec.budgetMs !== undefined) {
        const fit = Math.max(0, Math.floor((spec.budgetMs * this.policy.budgetFill - d.fixedMs) / Math.max(1, this.perItem(d))));
        if (fit < todo.length) {
          ds.deferred = todo.slice(fit);
          todo = todo.slice(0, fit);
        }
      }
      // 5. jobs for the rest
      const size = d.maxItems ?? Number.POSITIVE_INFINITY;
      for (let k = 0; k < todo.length; k += size) {
        const j = this.newJob(d, key, todo.slice(k, k + size), r, now);
        j.dependents.push({ request: id, demand: i });
        for (const it of j.items) ds.awaiting.set(it, j.id);
        made++;
      }
      if (d.label) waitsFor.set(d.label, [...new Set(ds.awaiting.values())]);
    });
    spec.demands.forEach((d, i) => {
      if (!d.after) return;
      const before = d.after.flatMap(l => {
        const ids = waitsFor.get(l);
        if (!ids) throw new Error(`${id}: demand ${d.family} is after '${l}', which no demand of the request is labelled`);
        return ids;
      });
      for (const jid of new Set(r.demands[i]!.awaiting.values())) {
        const j = this.jobs.get(jid)!;
        if (j.createdFor === id) j.after.push(...before);
      }
    });
    this.tagFor(r, now);
    this.note(now, 'submit', `${id} ${spec.requester} ${spec.event} ${spec.task} on ${spec.tree}: ${cached} items from evidence, ${shared} shared, ${made} jobs`);
    // the new request has attached to what it shares with the old one; only then does the old one let go
    if (spec.supersede !== false)
      for (const o of this.requests.values())
        if (o !== r && o.state === 'active' && o.spec.requester === spec.requester && o.spec.task === spec.task && o.spec.event === spec.event) {
          this.stats.superseded++;
          o.supersededBy = id;
          this.endRequest(o, 'superseded', now);
          this.note(now, 'supersede', `${o.id} superseded by ${id}`);
          r.supersedes = [...(r.supersedes ?? []), o.id];
        }
    this.settle(r, now);
    return id;
  }

  /** Start-time fair queueing over requests. A request starts where its requester's last one ended, or at the
   * request now being served if that is later, and ends its own work further on. Requests are served by start tag,
   * and among equal tags the one with the least work still queued goes first. So of two requests that arrive
   * together the short one is done first, and one that is nearly done is not held up by a newcomer; a requester who
   * submits one after another queues behind others' requests, not ahead; and one who was idle earns no credit. */
  private tagFor(r: RequestState, now: number): void {
    if (this.policy.order === 'fifo') {
      r.tag = now;
      return;
    }
    let work = 0;
    for (const j of this.jobs.values()) if (j.createdFor === r.id && j.state === 'queued') work += this.width(j) * this.estimate(j);
    let serving = Number.POSITIVE_INFINITY;
    for (const h of this.hosts.values())
      for (const id of h.running)
        for (const d of this.jobs.get(id)!.dependents) {
          const o = this.requests.get(d.request)!;
          if (o !== r && this.policy.rank[o.spec.event] === this.policy.rank[r.spec.event]) serving = Math.min(serving, o.tag);
        }
    if (Number.isFinite(serving)) this.vtime = Math.max(this.vtime, serving);
    const who = `${r.spec.requester}|${this.policy.rank[r.spec.event]}`;
    r.tag = Math.max(this.vtime, this.finishTag.get(who) ?? 0);
    r.work = work;
    this.finishTag.set(who, r.tag + work / ((this.policy.weights[r.spec.requester] ?? 1) * (r.spec.weight ?? 1)));
  }

  cancel(id: string, now: number): void {
    const r = this.requests.get(id);
    if (r && r.state === 'active') this.endRequest(r, 'cancelled', now);
  }

  /** evidence from before the scheduler started: a demand's items are known to pass on a tree (proven at `at`) */
  learn(d: Demand, tree: string, by = 'earlier', at = 0): void {
    const key = this.keyOf(d, tree);
    const proven = this.evidence.get(key) ?? new Map<string, Proof>();
    for (const it of d.items) proven.set(it, { job: by, at, tree });
    this.evidence.set(key, proven);
  }

  /** cores a job leaves free on a host for requests more urgent than it: none when they are lent to its request (the
   * head of its architecture's queue while no job they are kept for waits, CTK-044 design §4.1) */
  private headroom(h: HostState, j: Job, width: number, now: number): number {
    return this.lentTo(j) ? 0 : this.kept(h, j, width, now);
  }

  /** the request of `j` to which its architecture's kept cores are lent now, or undefined */
  private lentTo(j: Job): string | undefined {
    const head = this.lent.get(j.arch);
    return head ? j.dependents.find(d => head.has(d.request))?.request : undefined;
  }

  /** whether the kept cores are kept for `j`: a job of an urgent rank that uses the gate's cores (a test's, a timing
   * request's build; not a timed item, which takes a timing slot) */
  private keptFor(j: Job): boolean {
    return this.baseRank(j) <= this.policy.headroom.forRankAtMost && j.cores > 0 && !j.needs.includes(TIMING);
  }

  /** the cores kept for test work that a job leaves free on a host, lent or not */
  private kept(h: HostState, j: Job, width: number, now: number): number {
    const p = this.policy.headroom;
    const rank = this.baseRank(j);
    if (!p.share || rank <= p.forRankAtMost) return 0;
    // work that an urgent job may stop at once is no obstacle to it
    if (j.preemptible && this.policy.preempt.enabled && rank >= p.fillRankAtLeast) return 0;
    if (p.windowMs > 0) {
      const last = this.lastUrgent.get(j.arch);
      if (last === undefined || now - last > p.windowMs) return 0;
    }
    const keep = Math.floor(h.spec.cores * p.share); // two of uu's sixteen cores; one of bling's ten
    return width > h.spec.cores - keep ? 0 : keep; // a job as wide as the host has it whole
  }

  private keyOf(d: Demand, tree: string): string {
    const params = d.params && Object.keys(d.params).length ? `|${JSON.stringify(Object.entries(d.params).sort())}` : '';
    // a fingerprint that misses a part (`?`) says nothing about another tree: keyed by tree
    return `${d.family}|${d.variant}|${d.arch}|${this.policy.keyBy === 'tree' || d.inputs.endsWith('?') ? `tree:${tree}` : d.inputs}${params}`;
  }

  private requesterOf(request: string): string {
    return this.requests.get(request)?.spec.requester ?? '?';
  }

  /** why no host could ever run the demand, or null */
  private unrunnable(d: Demand): string | null {
    const ofArch = [...this.hosts.values()].filter(h => h.spec.arch === d.arch);
    if (!ofArch.length) return `no ${d.arch} host`;
    const missing = (d.needs ?? []).filter(n => !ofArch.some(h => this.has(h, n)));
    if (missing.length) return `no ${d.arch} host has ${missing.join(', ')}`;
    if (!ofArch.some(h => (d.needs ?? []).every(n => this.has(h, n)))) return `no ${d.arch} host has all of ${d.needs!.join(', ')}`;
    return null;
  }

  private has(h: HostState, need: string): boolean {
    return need === TIMING || need === TIMING_HOST ? !!h.spec.timing : !!h.spec.data?.includes(need) || h.spec.exclusive?.[need] !== undefined;
  }

  private perItem(d: Pick<Demand, 'family' | 'variant' | 'arch' | 'perItemMs'>): number {
    return this.history.get(`${d.family}|${d.variant}|${d.arch}`)?.perItemMs ?? d.perItemMs;
  }

  /** what a job occupies while it runs, for fair queueing's work: its cores, and a timed job its timing slot (it keeps
   * none of the gate's cores busy, but two timing requests share the slots by their work, CTK-043) */
  private width(j: Job): number {
    return j.needs.includes(TIMING) ? Math.max(1, j.cores) : j.cores;
  }

  /** a job's expected wall time: its fixed part and its items at the observed rate, or the declared one */
  estimate(j: Job): number {
    return j.fixedMs + this.perItem(j) * j.items.length;
  }

  private newJob(d: Demand, key: string, items: string[], r: RequestState, now: number): Job {
    const j: Job = {
      id: `j${++this.seq}`,
      key,
      family: d.family,
      variant: d.variant,
      arch: d.arch,
      tree: r.spec.tree,
      items,
      cores: d.cores,
      fixedMs: d.fixedMs,
      perItemMs: d.perItemMs,
      timeoutMs: d.timeoutMs,
      needs: d.needs ?? [],
      preemptible: !!d.preemptible,
      ...(d.suite ? { suite: d.suite } : {}),
      ...(d.params ? { params: d.params } : {}),
      ...(d.run ? { run: d.run } : {}),
      ...(d.memoryHeavy ? { memoryHeavy: true } : {}),
      ...(d.upTo ? { upTo: d.upTo } : {}),
      ...(d.batch ? { batch: d.batch } : {}),
      state: 'queued',
      createdFor: r.id,
      dependents: [],
      after: [],
      queuedAt: now,
      attempt: 1,
      avoid: [],
    };
    this.jobs.set(j.id, j);
    return j;
  }

  /** some items of a queued job become a job of their own, with everyone who was waiting for them */
  private carve(j: Job, items: string[]): Job {
    const mine = new Set(items);
    const c: Job = { ...j, id: `j${++this.seq}`, items, dependents: [], after: [...j.after], avoid: [...j.avoid] };
    this.jobs.set(c.id, c);
    j.items = j.items.filter(it => !mine.has(it));
    j.dependents = j.dependents.filter(ref => {
      const ds = this.requests.get(ref.request)!.demands[ref.demand]!;
      let moved = false;
      let stays = false;
      for (const [it, jid] of ds.awaiting) {
        if (jid !== j.id) continue;
        if (mine.has(it)) {
          ds.awaiting.set(it, c.id);
          moved = true;
        } else stays = true;
      }
      if (moved) c.dependents.push(ref);
      return stays;
    });
    for (const x of this.jobs.values()) if (x.after.includes(j.id)) x.after.push(c.id);
    return c;
  }

  /** a job that takes over some items of one that ended without their outcomes */
  private continueJob(old: Job, items: string[], now: number, patch: Partial<Job>): Job {
    const j: Job = { ...old, id: `j${++this.seq}`, items, state: 'queued', dependents: [], after: [], startedAt: undefined, endedAt: undefined, host: undefined, blocked: undefined, blockKind: undefined, lastBlock: undefined, stopReason: undefined, preemptAsked: false, replacedBy: undefined, width: undefined, neighbours: undefined, slot: undefined, avoid: [...old.avoid],
      // its own grant: the measured use is divided by the most workers it had, not the job it replaces (PR #42 review)
      workers: undefined, workersMost: undefined, ...patch };
    this.jobs.set(j.id, j);
    const mine = new Set(items);
    for (const ref of old.dependents) {
      const ds = this.requests.get(ref.request)!.demands[ref.demand]!;
      let any = false;
      for (const [it, jid] of ds.awaiting)
        if (jid === old.id && mine.has(it)) {
          ds.awaiting.set(it, j.id);
          any = true;
        }
      if (any) j.dependents.push(ref);
    }
    if (!j.confirmOf) {
      old.replacedBy = j.id;
      for (const x of this.jobs.values()) if (x.after.includes(old.id)) x.after.push(j.id);
    }
    if (!j.dependents.length) {
      j.state = 'cancelled';
      j.endedAt = now;
    }
    return j;
  }

  /** give an item's outcome to every demand waiting for it from this job */
  private deliver(j: Job, items: Iterable<string>, result: (item: string) => Omit<ItemResult, 'via' | 'job'>): void {
    const list = [...items];
    for (const ref of j.dependents) {
      const ds = this.requests.get(ref.request)!.demands[ref.demand]!;
      for (const it of list)
        if (ds.awaiting.get(it) === j.id) {
          ds.awaiting.delete(it);
          let res = result(it);
          const proof = ds.audits?.get(it);
          // the audit: another tree's evidence said pass; a re-run that does not pass is a disagreement
          if (proof && res.outcome !== 'pass' && res.outcome !== 'error' && res.outcome !== 'not-run') {
            this.stats.disagreements++;
            this.evidence.delete(ds.key);
            res = { ...res, outcome: res.outcome === 'flaky' ? 'flaky' : 'fail', note: `audit: ${proof.job} proved it on ${proof.tree}, with the same inputs; here it is ${res.outcome}${res.note ? ` (${res.note})` : ''}` };
            this.note(j.endedAt ?? 0, 'audit', `${ref.request} ${ds.spec.family} @${ds.spec.arch} ${it}: ${proof.job} proved it on ${proof.tree}, ${j.id} on ${j.tree} did not (${result(it).outcome}): that work's evidence is dropped`);
          }
          ds.results.set(it, { ...res, via: j.createdFor === ref.request ? 'run' : 'shared', job: j.id });
        }
    }
  }

  /** a demand stops waiting for some items; jobs nobody waits for any more are cancelled or stopped */
  private detach(r: RequestState, ds: DemandState, items: string[], now: number, as?: Omit<ItemResult, 'via'>): void {
    const touched = new Set<string>();
    for (const it of items) {
      const jid = ds.awaiting.get(it);
      if (!jid) continue;
      ds.awaiting.delete(it);
      touched.add(jid);
      if (as) ds.results.set(it, { ...as, via: 'run' });
    }
    for (const jid of touched) this.trim(this.jobs.get(jid)!, now);
  }

  private trim(j: Job, now: number): void {
    const needed = new Set<string>();
    j.dependents = j.dependents.filter(ref => {
      const ds = this.requests.get(ref.request)!.demands[ref.demand]!;
      let any = false;
      for (const it of j.items)
        if (ds.awaiting.get(it) === j.id) {
          needed.add(it);
          any = true;
        }
      return any;
    });
    if (j.state === 'queued') {
      if (!needed.size) {
        j.state = 'cancelled';
        j.endedAt = now;
        this.stats.jobsCancelled++;
      } else if (needed.size < j.items.length) j.items = j.items.filter(it => needed.has(it));
    } else if (j.state === 'running' && !needed.size) {
      j.state = 'stopping';
      j.stopReason = 'unneeded';
      this.outbox.push({ type: 'kill', job: j.id, host: j.host!, reason: 'nobody waits for it any more' });
    }
  }

  private endRequest(r: RequestState, state: 'superseded' | 'cancelled', now: number): void {
    for (const ds of r.demands) this.detach(r, ds, [...ds.awaiting.keys()], now);
    r.state = state;
    r.finishedAt = now;
    this.releaseSlots(r.id);
    // whoever waits for it gets its end (a cancelled request's wait would otherwise never return)
    this.onReport?.(this.view(r.id));
  }

  private releaseSlots(request: string): void {
    for (const h of this.hosts.values()) h.slotHolders = h.slotHolders.filter(x => x !== request);
  }

  private failed(r: RequestState): boolean {
    for (const ds of r.demands) {
      if (ds.spec.strength === 'diagnostic') continue;
      for (const res of ds.results.values()) if (res.outcome === 'fail' || res.outcome === 'timeout' || res.outcome === 'flaky') return true;
    }
    return false;
  }

  /** a request with nothing left to wait for gets its verdict */
  private settle(r: RequestState, now: number): void {
    if (r.state !== 'active') return;
    if (r.spec.stopOnFail && this.failed(r))
      for (const ds of r.demands) this.detach(r, ds, [...ds.awaiting.keys()], now, { outcome: 'not-run', note: 'the request stopped at its first failure' });
    for (const ds of r.demands) if (ds.awaiting.size) return;
    let incomplete = false;
    for (const ds of r.demands) {
      if (ds.spec.strength === 'diagnostic') continue;
      for (const res of ds.results.values()) if (res.outcome === 'error' || res.outcome === 'not-run') incomplete = true;
    }
    r.state = 'done';
    r.finishedAt = now;
    r.verdict = this.failed(r) ? 'fail' : incomplete ? 'incomplete' : 'pass';
    this.releaseSlots(r.id);
    this.note(now, 'done', `${r.id} ${r.spec.requester} ${r.spec.event} ${r.spec.task}: ${r.verdict} after ${seconds(now - r.submittedAt)}`);
    this.onReport?.(this.view(r.id));
  }

  // ---------------------------------------------------------------- job ends

  jobEnded(id: string, end: JobEnd, now: number): void {
    const j = this.jobs.get(id);
    if (!j || (j.state !== 'running' && j.state !== 'stopping')) return;
    const h = this.host(j.host!);
    const reason = j.state === 'stopping' ? j.stopReason : undefined;
    if (j.neighbours) j.neighbours.end = this.neighbours(h, j.id, now);
    // the host: cores, resources, health
    this.account(h, now);
    h.running = h.running.filter(x => x !== id);
    for (const n of j.needs) if (h.spec.exclusive?.[n] !== undefined) h.held[n] = (h.held[n] ?? 1) - 1;
    if (end.kind === 'infra') {
      this.stats.infra++;
      // jobs that were already running when the host was paused fail too: they are no news
      h.probeAt = 0;
      if (++h.infraStreak >= this.policy.suspectAfter && now >= h.drainedUntil) {
        h.drainedUntil = now + h.drainMs;
        this.stats.drains++;
        this.note(now, 'drain', `${h.spec.name} takes no jobs for ${seconds(h.drainMs)}: ${h.infraStreak} infrastructure failures in a row (${end.error ?? 'no reason given'})`);
        h.drainMs *= 2;
      }
    } else if (end.kind !== 'lost' && end.kind !== 'setup') {
      // a setup end (a fetch of the tree failed) says nothing about the host either way
      this.well(h, now);
    }
    // who pays: the requesters waiting for it, in equal parts
    const ran = now - j.startedAt!;
    const payers = [...new Set((j.dependents.length ? j.dependents.map(d => d.request) : [j.createdFor]).map(x => this.requesterOf(x)))];
    for (const p of payers) this.charge(p, ((j.charge ?? j.cores) * ran) / payers.length, now);
    if (end.kind === 'done' && j.items.length && !j.confirmOf) {
      const key = `${j.family}|${j.variant}|${j.arch}`;
      const seen = this.history.get(key);
      const per = Math.max(0, (end.ms ?? ran) - j.fixedMs) / j.items.length;
      this.history.set(key, seen ? { perItemMs: seen.perItemMs * 0.7 + per * 0.3, n: seen.n + 1 } : { perItemMs: per, n: 1 });
    }
    j.state = 'done';
    j.endedAt = now;

    const touched = new Set(j.dependents.map(d => d.request));
    const have = new Set(Object.keys(end.results));
    const failed = [...have].filter(it => end.results[it] === 'fail');
    const rest = j.items.filter(it => !have.has(it));
    if (failed.length || rest.length || [...have].some(it => end.results[it] !== 'pass')) j.bad = true;

    if (j.confirmOf) {
      // the second run of items that failed: a pass now is a flake, never a pass
      for (const it of have) if (end.results[it] === 'pass') this.flaky.add(`${j.key}#${it}`);
      this.deliver(j, j.items, it =>
        end.results[it] === 'pass' ? { outcome: 'flaky', note: `failed in ${j.confirmOf}, passed in ${j.id} on the same inputs` } : { outcome: 'fail', note: have.has(it) ? `failed twice (${j.confirmOf}, ${j.id})` : `failed in ${j.confirmOf}; the confirming run did not finish` },
      );
    } else {
      // only a job whose run may stand for its inputs proves anything (JobEnd.evidence)
      if (end.evidence !== false) {
        const proven = this.evidence.get(j.key) ?? new Map<string, Proof>();
        this.evidence.set(j.key, proven);
        for (const it of have) if (end.results[it] === 'pass' && !this.flaky.has(`${j.key}#${it}`)) proven.set(it, { job: j.id, at: now, tree: j.tree });
      }
      const wanted = j.dependents.some(d => this.requests.get(d.request)!.spec.confirmFailures);
      const confirm = end.kind === 'done' && wanted && failed.length > 0 && failed.length <= this.policy.confirmMax ? new Set(failed) : new Set<string>();
      this.deliver(j, [...have].filter(it => !confirm.has(it)), it => ({ outcome: end.results[it]! }));
      if (confirm.size) {
        this.stats.confirmations++;
        const c = this.continueJob(j, [...confirm], now, { confirmOf: j.id, attempt: 1, avoid: [h.spec.name], queuedAt: now, bad: false });
        this.note(now, 'confirm', `${c.id} reruns ${confirm.size} failed items of ${j.id} ${j.family} @${j.arch}`);
      }
      if (rest.length) this.unfinished(j, rest, end, reason, h, now, failed.length > 0);
    }

    // jobs that were to run after this one
    if (!j.replacedBy)
      for (const x of this.jobs.values()) {
        if (x.state !== 'queued' || !x.after.includes(j.id) || !j.bad) continue;
        this.deliver(x, x.items, () => ({ outcome: 'not-run', note: `${j.family}${j.variant ? ` ${j.variant}` : ''}, which it runs after, did not pass` }));
        x.state = 'cancelled';
        x.endedAt = now;
        x.bad = true;
        for (const d of x.dependents) touched.add(d.request);
      }
    for (const rid of touched) this.settle(this.requests.get(rid)!, now);
  }

  /** a job ended without outcomes for some items */
  private unfinished(j: Job, rest: string[], end: JobEnd, reason: Job['stopReason'], h: HostState, now: number, bad: boolean): void {
    if (end.kind === 'stopped' && reason === 'preempted') {
      // what it finished is evidence already; the rest waits again, as old as it was
      const c = this.continueJob(j, rest, now, { bad });
      this.note(now, 'preempt', `${j.id} ${j.family} stopped on ${h.spec.name} with ${j.items.length - rest.length} of ${j.items.length} items done; ${c.id} has the other ${rest.length}`);
      return;
    }
    if (end.kind === 'stopped' && reason === 'unneeded') return;
    if (end.kind === 'stopped' && reason === 'timeout') {
      this.stats.timeouts++;
      if (this.policy.retryTimeout && j.attempt === 1) {
        this.stats.retries++;
        const c = this.continueJob(j, rest, now, { attempt: 2, timeoutMs: j.timeoutMs * 2, queuedAt: now, bad });
        this.note(now, 'timeout', `${j.id} ${j.family} @${j.arch} timed out on ${h.spec.name} after ${seconds(j.timeoutMs)}; ${c.id} runs it once more with ${seconds(c.timeoutMs)}`);
        return;
      }
      this.note(now, 'timeout', `${j.id} ${j.family} @${j.arch} timed out on ${h.spec.name} after ${seconds(j.timeoutMs)}`);
      this.deliver(j, rest, () => ({ outcome: 'timeout', note: `timed out after ${seconds(j.timeoutMs)} on ${h.spec.name}${j.attempt > 1 ? `, attempt ${j.attempt}` : ''}` }));
      return;
    }
    if (end.kind === 'setup') {
      // the tree's fault (a fetch failed): the same tree fails the same way anywhere, so no retry, and no host is blamed
      this.note(now, 'setup', `${j.id} ${j.family} @${j.arch} could not start on ${h.spec.name}: ${end.error ?? 'its setup failed'}`);
      this.deliver(j, rest, () => ({ outcome: 'error', note: end.error ?? `its setup failed on ${h.spec.name}` }));
      return;
    }
    if (end.kind === 'lost' || end.kind === 'infra') {
      if (end.kind === 'lost') this.stats.lost++;
      // a failure on a host that is paused for failing everything says nothing about the job: it costs no attempt
      const hostsFault = end.kind === 'infra' && h.drainedUntil > now;
      if (hostsFault || j.attempt <= this.policy.maxInfraRetries) {
        this.stats.retries++;
        const c = this.continueJob(j, rest, now, { attempt: hostsFault ? j.attempt : j.attempt + 1, avoid: end.kind === 'infra' ? [...new Set([...j.avoid, h.spec.name])] : j.avoid, bad });
        this.note(now, 'retry', `${j.id} ${j.family} @${j.arch} did not run on ${h.spec.name} (${end.error ?? end.kind}); queued again as ${c.id}`);
        return;
      }
      this.note(now, 'gave-up', `${j.id} ${j.family} @${j.arch}: ${end.error ?? end.kind}, after ${j.attempt} attempts`);
      this.deliver(j, rest, () => ({ outcome: 'error', note: `could not be run: ${end.error ?? end.kind} (${j.attempt} attempts)` }));
      return;
    }
    // it ran to its end and left these without an outcome: its runner died before reporting them (a crash at import, a
    // type-check before the first test). How it ended and the first error line of its output are the cause; the client
    // prints them once per job, not once per item (CTK-035)
    const u: Unreported = { how: end.error ?? 'exited 0', ...(end.firstError ? { line: end.firstError } : {}) };
    this.note(now, 'unreported', `${j.id} ${j.family} @${j.arch} ended without an outcome for ${rest.length} of its ${j.items.length} items: ${u.how}${u.line ? `: ${u.line}` : ''}`);
    this.deliver(j, rest, () => ({ outcome: 'error', note: `did not report: ${u.how}${u.line ? `: ${u.line}` : ''}`, unreported: u }));
  }

  private charge(requester: string, coreMs: number, now: number): void {
    const u = this.usage.get(requester);
    const decayed = u ? u.v * 0.5 ** ((now - u.at) / this.policy.halfLifeMs) : 0;
    this.usage.set(requester, { v: decayed + coreMs, at: now });
  }

  /** each requester's recent use: what it was charged, decayed, and its share of what is running now */
  usageNow(now: number): Map<string, number> {
    const out = new Map<string, number>();
    for (const [who, u] of this.usage) out.set(who, u.v * 0.5 ** ((now - u.at) / this.policy.halfLifeMs));
    for (const h of this.hosts.values())
      for (const id of h.running) {
        const j = this.jobs.get(id)!;
        const who = [...new Set(j.dependents.map(d => this.requesterOf(d.request)))];
        for (const w of who) out.set(w, (out.get(w) ?? 0) + (j.cores * this.estimate(j)) / who.length);
      }
    return out;
  }

  // ---------------------------------------------------------------- scheduling

  private baseRank(j: Job): number {
    let best = Number.POSITIVE_INFINITY;
    for (const d of j.dependents) best = Math.min(best, this.policy.rank[this.requests.get(d.request)!.spec.event]);
    return best;
  }

  /** the rank of the most urgent request waiting for the job, one better for each agingMs it has waited */
  rankOf(j: Job, now: number): number {
    const aged = this.policy.agingMs > 0 ? Math.floor((now - j.queuedAt) / this.policy.agingMs) : 0;
    return Math.max(0, this.baseRank(j) - aged);
  }

  private depsReady(j: Job): boolean {
    for (const id of j.after) {
      const a = this.jobs.get(id)!;
      if (a.state !== 'done' && a.state !== 'cancelled') return false;
    }
    return true;
  }

  /** hosts with a timed job running or waiting to start, during a scheduling pass: other work there keeps to
   * quietCores, and memory-heavy work waits (design §6.4) */
  private quiet = new Map<string, string>();
  /** a timed job waiting for its host to quiet: the host */
  private quietWait = new Map<string, string>();
  /** host -> the timed job that runs there but does not measure yet (its executor reports the lock free): memory-heavy
   * work that could not be stopped when it begins does not start (CTK-040 design §3.6) */
  private preparing = new Map<string, string>();
  /** architecture -> the requests at the head of its queue, to which its kept cores are lent during this pass */
  private lent = new Map<Arch, Set<string>>();

  schedule(now: number): Action[] {
    this.expire(now);
    this.quiet.clear();
    this.quietWait.clear();
    this.preparing.clear();
    for (const h of this.hosts.values())
      if (h.spec.quietCores !== undefined)
        for (const id of h.running) if (this.jobs.get(id)!.needs.includes(TIMING)) (h.measuring === false ? this.preparing : this.quiet).set(h.spec.name, id);
    const reserved = new Map<Arch, Reservation>();
    // what each request still has queued, in core-milliseconds: among requests with equal tags the one with the
    // least left goes first
    const left = new Map<string, number>();
    for (const j of this.jobs.values()) if (j.state === 'queued') left.set(j.createdFor, (left.get(j.createdFor) ?? 0) + this.width(j) * this.estimate(j));
    const place = (j: Job): { tag: number; work: number; first: number } => {
      let best = { tag: Number.POSITIVE_INFINITY, work: 0, first: 0 };
      for (const d of j.dependents) {
        const r = this.requests.get(d.request)!;
        const work = (left.get(r.id) ?? 0) / (r.spec.weight ?? 1);
        if (r.tag < best.tag || (r.tag === best.tag && work < best.work)) best = { tag: r.tag, work, first: r.submittedAt };
      }
      return best;
    };
    const queue = [...this.jobs.values()]
      .filter(j => j.state === 'queued' && this.depsReady(j))
      .map(j => ({ j, rank: this.rankOf(j, now), ...place(j), est: this.estimate(j) }))
      .sort((a, b) => a.rank - b.rank || a.tag - b.tag || a.work - b.work || a.first - b.first || b.est - a.est || a.j.queuedAt - b.j.queuedAt);
    // the kept cores of an architecture are lent to the first request in its queue of a rank urgent work does not stop
    // (a checkpoint), while no job they are kept for waits (CTK-044 design §4.1): that request's jobs, longest first, may
    // start in them, nobody else's, and a test that comes takes them back (preempt). The ranks urgent work stops (pr,
    // integrate, sweep, campaign) are not lent them: borrowing would make such work hold what a checkpoint or a timed
    // run's quiet share then waits for
    this.lent.clear();
    if (this.policy.preempt.enabled) {
      const urgent = new Set(queue.filter(({ j }) => this.keptFor(j)).map(({ j }) => j.arch));
      for (const { j } of queue) if (!urgent.has(j.arch) && !this.lent.has(j.arch) && !j.needs.includes(TIMING) && this.baseRank(j) < this.policy.preempt.victimsRankAtLeast) this.lent.set(j.arch, new Set(j.dependents.map(d => d.request)));
    }
    for (const { j } of queue) this.tryStart(j, now, reserved);
    // elastic jobs that run in batches grow into what nobody waits for, and give extras back when work waits; what they
    // gave back is admitted in the same pass (CTK-041 design §4.3)
    if (this.resize(now)) for (const { j } of queue) if (j.state === 'queued') this.tryStart(j, now, reserved);
    if (this.policy.preempt.enabled) this.preempt(now);
    const out = this.outbox;
    this.outbox = [];
    return out;
  }

  private expire(now: number): void {
    for (const h of this.hosts.values()) {
      if (h.drainedUntil && h.probeAt && h.running.length && now >= h.probeAt + this.policy.probeMs) this.well(h, now);
      for (const id of h.running) {
        const j = this.jobs.get(id)!;
        if (j.state === 'running' && now >= j.startedAt! + j.timeoutMs) {
          j.state = 'stopping';
          j.stopReason = 'timeout';
          this.outbox.push({ type: 'kill', job: j.id, host: h.spec.name, reason: `timed out after ${seconds(j.timeoutMs)}` });
        }
      }
    }
    for (const r of this.requests.values()) {
      if (r.state !== 'active') continue;
      if (r.spec.budgetMs !== undefined && !r.budgetExpired && now >= r.submittedAt + r.spec.budgetMs) {
        r.budgetExpired = true;
        for (const ds of r.demands) {
          if (ds.spec.strength !== 'recommended') continue;
          const late = [...ds.awaiting].filter(([, jid]) => this.jobs.get(jid)!.state === 'queued').map(([it]) => it);
          if (!late.length) continue;
          ds.deferred.push(...late);
          this.detach(r, ds, late, now);
        }
        this.settle(r, now);
      }
      if (r.spec.deadlineMs !== undefined && !r.deadlineReported && now >= r.submittedAt + r.spec.deadlineMs && r.state === 'active') {
        r.deadlineReported = true;
        this.onReport?.({ ...this.view(r.id), interim: true });
      }
    }
  }

  private drained(h: HostState, now: number): boolean {
    if (!h.drainedUntil) return false;
    return now < h.drainedUntil || h.running.length > 0; // after the pause: one job at a time until one ends well
  }

  /** start the job where it fits, or say why it waits; the first job waiting for cores reserves its start */
  private tryStart(j: Job, now: number, reserved: Map<Arch, Reservation>): boolean {
    j.blocked = undefined;
    j.blockKind = undefined;
    const est = this.estimate(j);
    // recommended work that cannot end within the budget of everyone waiting for it does not start
    const limits = j.dependents.map(d => {
      const r = this.requests.get(d.request)!;
      return r.demands[d.demand]!.spec.strength === 'recommended' && r.spec.budgetMs !== undefined ? r.submittedAt + r.spec.budgetMs : Number.POSITIVE_INFINITY;
    });
    if (limits.length && Math.max(...limits) < now + est) return this.block(j, 'budget', 'would not end within the budget');

    const able = [...this.hosts.values()].filter(h => h.spec.arch === j.arch && j.needs.every(n => this.has(h, n)));
    const up = able.filter(h => h.state === 'up');
    if (!up.length) return this.block(j, 'host', `${able.map(h => h.spec.name).join(', ') || `every ${j.arch} host`} unreachable`);
    const open = up.filter(h => !this.drained(h, now));
    if (!open.length) return this.block(j, 'host', `${up.map(h => h.spec.name).join(', ')} takes no jobs after infrastructure failures`);
    const fresh = open.filter(h => !j.avoid.includes(h.spec.name));
    const hosts = fresh.length ? fresh : open;

    const fits: { h: HostState; free: number; width: number; charge: number; memKb: number | undefined; workers: number; viaExtra: boolean; slot?: number; borrows: boolean }[] = [];
    const short: { h: HostState; width: number; charge: number; keep: number }[] = [];
    let why = '';
    const timed = j.needs.includes(TIMING);
    for (const h of hosts) {
      const capH = this.cap(h);
      if (capH === 0 && j.cores > 0) {
        why ||= `${h.spec.name} takes no jobs now: ${h.limitWhy ?? 'its capacity is 0'}`;
        j.blockKind = 'host';
        continue;
      }
      const width = Math.min(j.cores, capH);
      const taken = j.needs.find(n => h.spec.exclusive?.[n] !== undefined && (h.held[n] ?? 0) >= h.spec.exclusive[n]!);
      if (taken) {
        why ||= `${taken} on ${h.spec.name} is held by ${h.running.filter(x => this.jobs.get(x)!.needs.includes(taken)).join(', ')}`;
        j.blockKind = 'resource';
        continue;
      }
      // a timed job takes a timing slot (CTK-043): one free in a held group, a firm group's, or an open elastic group's
      let slot: SlotChoice | undefined;
      if (timed) {
        const s = this.slotFor(j, h);
        if (typeof s === 'string') {
          why ||= s;
          j.blockKind = 'resource';
          continue;
        }
        slot = s;
      }
      const prepBy = this.preparing.get(h.spec.name);
      if (prepBy && !timed && j.memoryHeavy && !j.preemptible) {
        why ||= `memory-heavy and not preemptible: it waits while ${prepBy} builds to time on ${h.spec.name} (it could not be stopped when the timing starts)`;
        j.blockKind = 'quiet';
        continue;
      }
      const quietBy = this.quiet.get(h.spec.name);
      if (quietBy && quietBy !== j.id && !timed) {
        if (j.memoryHeavy) {
          why ||= `memory-heavy: it waits while ${quietBy} times on ${h.spec.name}`;
          j.blockKind = 'quiet';
          continue;
        }
        const others = this.declared(h) - h.running.filter(x => x === quietBy).reduce((n, x) => n + this.widthOf(this.jobs.get(x)!, h), 0);
        if (others + width > this.quietCap(h, 0)) {
          why ||= `${h.spec.name} keeps to ${this.quietCap(h, 0)} cores of other work beside the timed ${quietBy} (${others} in use)`;
          j.blockKind = 'quiet';
          continue;
        }
      }
      // a firm group's slot quiets the host; an elastic group opens only when nothing need be quieted (slotFor)
      if (timed && slot!.firm && h.spec.quietCores !== undefined) {
        // a host whose executor reports its timing lock quiets when the measurement begins: the timed job waits only for
        // what could not be stopped then (CTK-040 design §3.6)
        const phased = h.measuring !== undefined;
        const live = h.running.map(x => this.jobs.get(x)!).filter(x => !phased || !x.preemptible);
        const others = live.reduce((n, x) => n + this.widthOf(x, h), 0);
        const heavy = live.filter(x => x.memoryHeavy);
        const room = this.quietCap(h, slot!.cost);
        if (others > room || heavy.length) {
          // the host quiets for it: nothing more starts there beyond the cap, and preemptible work above it is stopped
          this.quiet.set(h.spec.name, j.id);
          this.quietWait.set(j.id, h.spec.name);
          why ||= `waiting for ${h.spec.name} to quiet: ${others} cores of other work running, at most ${room} beside a timed run${heavy.length ? `; memory-heavy ${heavy.map(x => `${x.id} ${x.family}`).join(', ')}` : ''}`;
          j.blockKind = 'quiet';
          continue;
        }
      }
      let free: number;
      if (this.policy.slots) {
        const holds = h.slotHolders.includes(j.createdFor);
        if (!holds && h.slotHolders.length >= (h.spec.slots ?? 1)) {
          why ||= `${h.spec.name} has no free slot (${h.slotHolders.map(x => `${x} of ${this.requesterOf(x)}`).join(', ')})`;
          j.blockKind = 'slot';
          continue;
        }
        free = h.spec.cores - h.running.map(x => this.jobs.get(x)!).filter(x => x.createdFor === j.createdFor).reduce((n, x) => n + Math.min(x.cores, h.spec.cores), 0);
      } else free = capH - this.busy(h);
      const { charge, memKb } = this.policy.slots ? { charge: width, memKb: undefined } : this.predict(j, h, width);
      const keep = this.policy.slots ? 0 : this.headroom(h, j, charge, now);
      const borrows = !this.policy.slots && keep === 0 && free - this.kept(h, j, charge, now) < charge;
      if (free - keep < charge) {
        short.push({ h, width, charge, keep });
        continue;
      }
      const mem = this.memoryShort(j, h, memKb);
      if (mem) {
        why ||= mem;
        j.blockKind = 'memory';
        continue;
      }
      // elastic (CTK-041 design §4.3): its least fits; extras from what is spare, if nobody else waits
      let workers = j.cores;
      let grown = { width, charge, memKb };
      if (!this.policy.slots && j.upTo && j.upTo > j.cores && reserved.get(j.arch)?.host !== h.spec.name && this.extrasAllowed(j, h))
        for (let w = j.cores + 1, most = this.most(j, h); w <= most; w++) {
          const ww = Math.min(w, capH);
          const p = this.predict(j, h, ww, w);
          // a job sized only at its start holds its extras until it ends: it gets them only when its family was
          // measured, and at most half of what is spare beside its least, so that work arriving later finds room; a
          // batched one gives them back when work waits, and may take all of it (CTK-041 design §4.3)
          const startOnly = !j.batch;
          if (startOnly && (!p.measured || p.charge - charge > (free - keep - charge) / 2)) break;
          if (free - keep < p.charge || this.memoryShort(j, h, p.memKb)) break;
          workers = w;
          grown = { width: ww, charge: p.charge, memKb: p.memKb };
        }
      const res = reserved.get(j.arch);
      if (res && res.host === h.spec.name && res.job !== j.id && now + est > res.at) {
        if (charge > res.extra) {
          why ||= `would delay ${res.job}, which starts on ${h.spec.name} in about ${seconds(res.at - now)}`;
          j.blockKind = 'cores';
          continue;
        }
        fits.push({ h, free, width, charge, memKb, workers: j.cores, viaExtra: true, borrows, ...(slot ? { slot: slot.slot } : {}) });
      } else fits.push({ h, free, ...grown, workers, viaExtra: false, borrows, ...(slot ? { slot: slot.slot } : {}) });
    }
    if (fits.length) {
      fits.sort((a, b) => b.free - b.charge - (a.free - a.charge) || (a.h.spec.name < b.h.spec.name ? -1 : 1));
      const { h, width, charge, memKb, workers, viaExtra, slot, borrows } = fits[0]!;
      if (borrows) this.note(now, 'job', `${j.id} ${j.family} starts in the cores kept for test work on ${h.spec.name}: lent to ${this.lentTo(j)}, first in the ${j.arch} queue, while no test waits`);
      if (viaExtra) reserved.get(j.arch)!.extra -= charge;
      this.account(h, now);
      if (h.drainedUntil) h.probeAt = now;
      j.state = 'running';
      j.host = h.spec.name;
      j.startedAt = now;
      j.blocked = undefined;
      j.blockKind = undefined;
      j.width = width;
      j.charge = charge;
      if (borrows) j.borrowed = true;
      else delete j.borrowed;
      if (j.upTo) {
        j.workers = workers;
        j.workersMost = Math.max(j.workersMost ?? 0, workers);
      } else delete j.workers;
      if (memKb !== undefined) j.memKb = memKb;
      else delete j.memKb;
      if (timed) {
        j.slot = slot;
        j.neighbours = { start: this.neighbours(h, j.id, now) };
        if (h.spec.quietCores !== undefined) (h.measuring === false ? this.preparing : this.quiet).set(h.spec.name, j.id);
      }
      h.running.push(j.id);
      for (const n of j.needs) if (h.spec.exclusive?.[n] !== undefined) h.held[n] = (h.held[n] ?? 0) + 1;
      if (this.policy.slots && !h.slotHolders.includes(j.createdFor)) h.slotHolders.push(j.createdFor);
      for (const d of j.dependents) this.requests.get(d.request)!.firstStartAt ??= now;
      this.stats.jobsStarted++;
      this.outbox.push({ type: 'start', job: j, host: h.spec.name });
      return true;
    }
    if (short.length) {
      // when would enough cores be free, going by the estimates of what runs
      let best: Reservation | null = null;
      // what the message says of the best: the cores kept for test work beside the job's own, and whether the estimate
      // is "now" only because the jobs it waits for have run past their estimates (CTK-033 C9)
      let said = { keep: 0, overrun: false };
      let shortBy = short[0]!;
      for (const s of short) {
        const { h, charge: w, keep } = s;
        const width = w + keep;
        let free = this.cap(h) - this.busy(h);
        let at = now;
        let overrun = false;
        const ends = h.running.map(x => this.jobs.get(x)!).map(x => ({ due: x.startedAt! + this.estimate(x), cores: this.chargeOf(x, h) })).map(e => ({ ...e, at: Math.max(now, e.due) })).sort((a, b) => a.at - b.at);
        for (const e of ends) {
          if (free >= width) break;
          free += e.cores;
          at = e.at;
          overrun ||= e.due <= now;
        }
        if (free >= width && (!best || at < best.at)) {
          best = { job: j.id, host: h.spec.name, at, extra: free - width };
          said = { keep, overrun: overrun && at === now };
          shortBy = s;
        }
      }
      if (best) {
        if (this.policy.backfill && !this.policy.slots && !reserved.has(j.arch)) reserved.set(j.arch, best);
        const charged = shortBy.charge !== shortBy.width ? ` (charged ${num(shortBy.charge)}, given ${shortBy.width}, as measured)` : '';
        const cores = `${shortBy.charge !== shortBy.width ? num(shortBy.charge) : Math.min(j.cores, this.cap(this.host(best.host)))} cores on ${best.host}${charged}${said.keep ? ` (and ${said.keep} kept for test work)` : ''}`;
        return this.block(j, 'cores', `waiting for ${cores}${said.overrun ? '; the jobs holding them have run past their estimates' : `, free in about ${seconds(best.at - now)}`}`);
      }
    }
    return this.block(j, j.blockKind ?? 'cores', why || 'no host can take it now');
  }

  private block(j: Job, kind: NonNullable<Job['blockKind']>, why: string): false {
    j.blockKind = kind;
    j.blocked = why;
    if (j.lastBlock?.kind !== kind || j.lastBlock.why !== why) j.lastBlock = { kind, why };
    return false;
  }

  /** an urgent job that has waited long enough stops preemptible work of the lowest ranks */
  private preempt(now: number): void {
    const p = this.policy.preempt;
    const waiting = [...this.jobs.values()].filter(j => j.state === 'queued' && j.blockKind === 'cores' && !j.preemptAsked && this.depsReady(j) && this.baseRank(j) <= p.forRankAtMost && now - j.queuedAt >= p.afterMs);
    waiting.sort((a, b) => a.queuedAt - b.queuedAt);
    for (const j of waiting)
      for (const h of this.hosts.values()) {
        if (h.spec.arch !== j.arch || h.state !== 'up' || this.drained(h, now) || !j.needs.every(n => this.has(h, n))) continue;
        const cores = this.predict(j, h, Math.min(j.cores, this.cap(h))).charge;
        const width = cores + this.headroom(h, j, cores, now); // what must be free for it to start
        const stopping = h.running.map(x => this.jobs.get(x)!).filter(x => x.state === 'stopping').reduce((n, x) => n + this.chargeOf(x, h), 0);
        let got = this.cap(h) - this.busy(h) + stopping;
        const mine = this.baseRank(j);
        // preemptible work of a worse rank, and for a job the kept cores are kept for, work that borrowed them (CTK-044)
        const takesBack = mine <= this.policy.headroom.forRankAtMost;
        const victims = h.running
          .map(x => ({ x: this.jobs.get(x)!, rank: this.baseRank(this.jobs.get(x)!) }))
          .filter(({ x, rank }) => x.state === 'running' && ((x.preemptible && rank >= p.victimsRankAtLeast) || (takesBack && x.borrowed)) && rank > mine)
          .sort((a, b) => b.rank - a.rank || (a.x.preemptions ?? 0) - (b.x.preemptions ?? 0) || b.x.startedAt! - a.x.startedAt!)
          .map(({ x }) => x);
        const stop: Job[] = [];
        for (const v of victims) {
          if (got >= width) break;
          stop.push(v);
          got += this.chargeOf(v, h);
        }
        if (got < width) continue;
        for (const v of stop) {
          v.state = 'stopping';
          v.stopReason = 'preempted';
          v.preemptions = (v.preemptions ?? 0) + 1;
          this.stats.preemptions++;
          this.outbox.push({ type: 'kill', job: v.id, host: h.spec.name, reason: `preempted for ${j.id} (${this.requesterOf(j.createdFor)} ${this.requests.get(j.createdFor)!.spec.event})` });
        }
        j.preemptAsked = true;
        break;
      }
    // a timed job waiting for its host to quiet: preemptible work above the cap is stopped, memory-heavy work first;
    // what cannot be stopped is waited for (explain says so)
    for (const [jid, name] of this.quietWait) {
      const j = this.jobs.get(jid)!;
      if (j.preemptAsked || now - j.queuedAt < p.afterMs) continue;
      this.quietDown(j, this.host(name));
      j.preemptAsked = true;
    }
    // a timed job that began to measure (its host's timing lock is held): what started while it built is stopped
    for (const [name, jid] of this.quiet) {
      const j = this.jobs.get(jid)!;
      const h = this.host(name);
      if (j.state === 'running' && h.measuring === true) this.quietDown(j, h);
    }
  }

  /** stop what the quiet rule beside the timed job `j` does not allow on `h`: preemptible memory-heavy work, and
   * preemptible work above `quietCores` or the capacity the timed jobs' holds leave (CTK-042) */
  private quietDown(j: Job, h: HostState): void {
    const p = this.policy.preempt;
    const name = h.spec.name;
    const live = h.running.map(x => this.jobs.get(x)!).filter(x => x.state === 'running' && x.id !== j.id);
    // a running timed job's hold is in the capacity already; a waiting one adds its slot's
    const adds = j.state === 'running' ? 0 : ((s: SlotChoice | string) => (typeof s === 'string' ? 0 : s.cost))(this.slotFor(j, h));
    const room = this.quietCap(h, adds);
    let excess = live.reduce((n, x) => n + this.widthOf(x, h), 0) - room;
    const victims = live
      .filter(x => x.preemptible && this.baseRank(x) >= p.victimsRankAtLeast)
      .sort((a, b) => Number(!!b.memoryHeavy) - Number(!!a.memoryHeavy) || this.baseRank(b) - this.baseRank(a) || (a.preemptions ?? 0) - (b.preemptions ?? 0) || b.startedAt! - a.startedAt!);
    for (const v of victims) {
      if (excess <= 0 && !v.memoryHeavy) break;
      v.state = 'stopping';
      v.stopReason = 'preempted';
      v.preemptions = (v.preemptions ?? 0) + 1;
      this.stats.preemptions++;
      excess -= this.widthOf(v, h);
      this.outbox.push({ type: 'kill', job: v.id, host: name, reason: `preempted for the timed ${j.id} (${this.requesterOf(j.createdFor)}): ${name} keeps to ${room} cores${v.memoryHeavy ? ' and no memory-heavy work' : ''} beside it` });
    }
  }


  /** the next time something happens by the clock alone: a timeout, a budget, a deadline, a drained host's return */
  nextWake(now: number): number | null {
    let at = Number.POSITIVE_INFINITY;
    const consider = (t: number) => {
      if (t > now && t < at) at = t;
    };
    for (const h of this.hosts.values()) {
      if (h.drainedUntil) consider(h.drainedUntil);
      if (h.drainedUntil && h.probeAt) consider(h.probeAt + this.policy.probeMs);
      for (const id of h.running) {
        const j = this.jobs.get(id)!;
        if (j.state === 'running') consider(j.startedAt! + j.timeoutMs);
      }
    }
    for (const r of this.requests.values()) {
      if (r.state !== 'active') continue;
      if (r.spec.budgetMs !== undefined && !r.budgetExpired) consider(r.submittedAt + r.spec.budgetMs);
      if (r.spec.deadlineMs !== undefined && !r.deadlineReported) consider(r.submittedAt + r.spec.deadlineMs);
    }
    const p = this.policy.preempt;
    for (const j of this.jobs.values()) {
      if (j.state !== 'queued') continue;
      if (p.enabled && !j.preemptAsked && this.baseRank(j) <= p.forRankAtMost) consider(j.queuedAt + p.afterMs);
      if (this.policy.agingMs > 0) consider(j.queuedAt + (Math.floor((now - j.queuedAt) / this.policy.agingMs) + 1) * this.policy.agingMs);
    }
    return Number.isFinite(at) ? at : null;
  }

  // ---------------------------------------------------------------- what a requester is told

  view(id: string): RequestView {
    const r = this.requests.get(id);
    if (!r) throw new Error(`no request ${id}`);
    const items = { total: 0, cached: 0, shared: 0, run: 0, pending: 0, deferred: 0 };
    const failures: Failure[] = [];
    let savedMs = 0;
    for (const ds of r.demands) {
      items.total += ds.spec.items.length;
      items.pending += ds.awaiting.size;
      items.deferred += ds.deferred.length;
      savedMs += ds.savedMs;
      for (const [item, res] of ds.results) {
        if (res.via === 'cache') items.cached++;
        else if (res.via === 'shared') items.shared++;
        else items.run++;
        if (res.outcome !== 'pass') failures.push({ family: ds.spec.family, variant: ds.spec.variant, arch: ds.spec.arch, item, outcome: res.outcome, ...(res.note ? { note: res.note } : {}) });
      }
    }
    let checked = 0;
    for (const ds of r.demands) checked += ds.audits?.size ?? 0;
    const disagreed = failures.filter(f => f.note?.startsWith('audit: '));
    // who superseded it: recorded since CTK-035; before, only the successor knew (its `supersedes`)
    const by = r.state === 'superseded' ? (r.supersededBy ?? [...this.requests.values()].find(o => o.supersedes?.includes(id))?.id) : undefined;
    return {
      id,
      requester: r.spec.requester,
      task: r.spec.task,
      event: r.spec.event,
      tree: r.spec.tree,
      ...(r.spec.config ? { config: r.spec.config.hash } : {}),
      ...(r.spec.serverCode ? { serverCode: r.spec.serverCode } : {}),
      ...(r.spec.source ? { source: r.spec.source } : {}),
      ...(r.spec.selection ? { selection: r.spec.selection } : {}),
      ...(r.spec.submission ? { submission: r.spec.submission } : {}),
      state: r.state,
      ...(by ? { supersededBy: by } : {}),
      verdict: r.verdict,
      submittedAt: r.submittedAt,
      firstStartAt: r.firstStartAt,
      finishedAt: r.finishedAt,
      items,
      savedMs,
      failures,
      ...(checked ? { audit: { checked, disagreed } } : {}),
    };
  }

  /** every item a request asked for, with its outcome: a `pr` verdict lists them all (CTK-029 design §5). An item
   * with no outcome yet is `pending`; one cut for the budget, `deferred`; an item a job ended without is `error` or
   * `not-run` (jobEnded), never a pass */
  ledger(id: string): LedgerLine[] {
    const r = this.requests.get(id);
    if (!r) throw new Error(`no request ${id}`);
    const out: LedgerLine[] = [];
    // a request that ended before its items had outcomes (superseded, cancelled): they will never run, so they are
    // `not-run`, never `pending` (CTK-035)
    const gone = r.state === 'superseded' || r.state === 'cancelled' ? (r.state === 'superseded' ? `superseded by ${this.view(id).supersededBy ?? 'a newer request'}` : 'the request was cancelled') : null;
    for (const ds of r.demands) {
      const deferred = new Set(ds.deferred);
      for (const item of ds.spec.items) {
        const res = ds.results.get(item);
        const outcome = res?.outcome ?? (deferred.has(item) ? 'deferred' : gone ? 'not-run' : 'pending');
        const note = res?.note ?? (!res && outcome === 'not-run' ? gone! : undefined);
        out.push({ family: ds.spec.family, variant: ds.spec.variant, arch: ds.spec.arch, item, strength: ds.spec.strength, outcome, ...(res ? { via: res.via } : {}), ...(res?.job ? { job: res.job } : {}), ...(note ? { note } : {}), ...(res?.unreported ? { unreported: res.unreported } : {}) });
      }
    }
    return out;
  }

  /** the requests that have outcomes from a job (their results name it): the one it was made for first, then those that
   * shared it or took its evidence, in submission order (`gate log jN`, CTK-035) */
  requestsOf(job: string): string[] {
    const out: string[] = [];
    for (const r of this.requests.values()) if (r.demands.some(ds => [...ds.results.values()].some(res => res.job === job))) out.push(r.id);
    const made = this.jobs.get(job)?.createdFor;
    return [...out.filter(x => x === made), ...out.filter(x => x !== made)];
  }

  /** why a request is not done: one line per job it waits for */
  explain(id: string, now: number): string[] {
    const r = this.requests.get(id);
    if (!r) throw new Error(`no request ${id}`);
    if (r.state !== 'active') {
      // its verdict is the suites' (known failures pass by their counts), which only `status` and `wait` judge: the
      // scheduler's per-item word would contradict them (CTK-033 C3). Counted by outcome: a superseded or cancelled
      // request's items that never ran are not passes (CTK-035)
      const v = this.view(id);
      const outcomes = v.items.cached + v.items.shared + v.items.run;
      const never = v.items.total - outcomes - v.items.deferred;
      const head =
        r.state === 'superseded'
          ? `${id} was superseded by ${v.supersededBy ?? 'a newer request'}${v.supersededBy ? `: its verdict is that one's (npm run gate -- wait ${v.supersededBy})` : ''}`
          : r.state === 'cancelled'
            ? `${id} was cancelled`
            : `${id} ended (${r.state}); its verdict: npm run gate -- status ${id}`;
      return [head, `items: ${outcomes - v.failures.length} passed, ${v.failures.length} did not pass${never ? `, ${never} not run (it was ${r.state})` : ''} (known failures included: status judges them by their suites)`];
    }
    const lines: string[] = [];
    const seen = new Set<string>();
    for (const ds of r.demands)
      for (const jid of ds.awaiting.values()) {
        if (seen.has(jid)) continue;
        seen.add(jid);
        const j = this.jobs.get(jid)!;
        const what = `${j.family}${j.variant ? ` ${j.variant}` : ''} @${j.arch}, ${j.items.length} items`;
        const whose = j.createdFor === id ? '' : ` (shared: made for ${this.requesterOf(j.createdFor)})`;
        if (j.state === 'running' || j.state === 'stopping') lines.push(`${what}${whose}: running on ${j.host} for ${seconds(now - j.startedAt!)}, about ${seconds(Math.max(0, j.startedAt! + this.estimate(j) - now))} left`);
        else if (!this.depsReady(j)) lines.push(`${what}${whose}: after ${j.after.map(a => this.jobs.get(a)!.family).join(', ')}`);
        else lines.push(`${what}${whose}: queued ${seconds(now - j.queuedAt)}, rank ${this.rankOf(j, now)}${j.blocked ? `: ${j.blocked}` : ''}`);
      }
    // when it is expected to end (CTK-035)
    const f = this.forecast(id, now);
    if (f) lines.push('blocked' in f ? etaText(f) : `expected to end in ${etaText(f)}, if nothing more urgent arrives`);
    // nothing to explain: say so, and name the command that waits (CTK-033 C7)
    const waiting = [...seen].some(jid => !['running', 'stopping'].includes(this.jobs.get(jid)!.state));
    if (!waiting) lines.push(`nothing blocked: ${seen.size ? 'its jobs are running' : 'its last results are being recorded'}; npm run gate -- wait ${id}`);
    return lines;
  }

  // ---------------------------------------------------------------- forecasts (CTK-035, design-doc/01 §6.3)

  /** when an active request is expected to end: this scheduler run forward on a copy of its live state (fork), so the
   * ranks, fair queueing, the hosts' capacity and the packer (reservations, backfilling, headroom, quiet cores,
   * preemption) decide the order, as they will. Every job takes its estimate (its history, else its configuration),
   * every item passes, nothing new is submitted. null: no such active request */
  forecast(id: string, now: number): ForecastResult | null {
    const r = this.requests.get(id);
    if (!r || r.state !== 'active') return null;
    return this.fork().runTo(id, now);
  }

  /** when a request not yet submitted would end if it were submitted now (items already proven take no time; a request
   * it would supersede ends) */
  forecastSpec(spec: RequestSpec, now: number): ForecastResult {
    const s = this.fork(spec);
    return s.runTo(s.submit(spec, now), now);
  }

  /** a copy of what a forecast changes: the hosts, the active requests and those the live jobs name, the live jobs and
   * the jobs they run after, fair queueing's tags, the history; of the evidence, only what `spec` would read. Nothing it
   * shares is written to (the demands' specs, the jobs' items arrays are replaced, never mutated) */
  private fork(spec?: RequestSpec): Scheduler {
    const s = new Scheduler([], this.policy);
    const live = [...this.jobs.values()].filter(j => j.state === 'queued' || j.state === 'running' || j.state === 'stopping');
    const reqs = new Set<string>();
    for (const r of this.requests.values()) if (r.state === 'active') reqs.add(r.id);
    for (const j of live) {
      reqs.add(j.createdFor);
      for (const d of j.dependents) reqs.add(d.request);
    }
    const jobs = new Set(live.map(j => j.id));
    for (const j of live) for (const a of j.after) jobs.add(a);
    for (const [name, h] of this.hosts) s.hosts.set(name, { ...h, running: [...h.running], held: { ...h.held }, slotHolders: [...h.slotHolders] });
    for (const id of reqs) {
      const r = this.requests.get(id);
      if (!r) continue;
      s.requests.set(id, {
        ...r,
        ...(r.supersedes ? { supersedes: [...r.supersedes] } : {}),
        demands: r.demands.map(ds => ({ ...ds, results: new Map(ds.results), awaiting: new Map(ds.awaiting), deferred: [...ds.deferred], ...(ds.audits ? { audits: new Map(ds.audits) } : {}) })),
      });
    }
    for (const id of jobs) {
      const j = this.jobs.get(id);
      if (j) s.jobs.set(id, { ...j, dependents: j.dependents.map(d => ({ ...d })), after: [...j.after], avoid: [...j.avoid], ...(j.neighbours ? { neighbours: { ...j.neighbours } } : {}) });
    }
    s.history = new Map(this.history);
    s.vtime = this.vtime;
    s.finishTag = new Map(this.finishTag);
    s.lastUrgent = new Map(this.lastUrgent);
    s.seq = this.seq;
    if (spec)
      for (const d of spec.demands) {
        const key = this.keyOf(d, spec.tree);
        const proven = this.evidence.get(key);
        if (proven) s.evidence.set(key, new Map(proven));
      }
    return s;
  }

  /** run this fork forward from `now` until request `id` ends */
  private runTo(id: string, now: number): ForecastResult {
    const r = this.requests.get(id)!;
    // what its times come from: its demands with work left, measured or configured
    let measured = 0;
    const configured: string[] = [];
    for (const ds of r.demands) {
      if (!ds.awaiting.size) continue;
      if (this.history.has(`${ds.spec.family}|${ds.spec.variant}|${ds.spec.arch}`)) measured++;
      else configured.push(`${ds.spec.family}${ds.spec.variant ? ` ${ds.spec.variant}` : ''} @${ds.spec.arch}`);
    }
    // a running job ends at its estimate; one already past it, a tenth of its estimate from now (at least 10 s)
    const waitsFor = new Set(r.demands.flatMap(ds => [...ds.awaiting.values()]));
    let overrun = false;
    const due = new Map<string, number>();
    for (const j of this.jobs.values()) {
      if (j.state !== 'running' && j.state !== 'stopping') continue;
      const at = j.startedAt! + this.estimate(j);
      if (j.state === 'stopping') due.set(j.id, now);
      else if (at > now) due.set(j.id, at);
      else {
        due.set(j.id, now + Math.max(10_000, 0.1 * this.estimate(j)));
        if (waitsFor.has(j.id)) overrun = true;
      }
    }
    /** a job ends: a running one with all its items passed, one being stopped with the share its run time covers */
    const end = (j: Job, t: number): void => {
      due.delete(j.id);
      if (j.state === 'running') this.jobEnded(j.id, { kind: 'done', results: Object.fromEntries(j.items.map(it => [it, 'pass' as const])), ms: this.estimate(j) }, t);
      else {
        const share = Math.min(1, Math.max(0, (t - j.startedAt!) / Math.max(1, this.estimate(j))));
        this.jobEnded(j.id, { kind: 'stopped', results: Object.fromEntries(j.items.slice(0, Math.floor(j.items.length * share)).map(it => [it, 'pass' as const])) }, t);
      }
    };
    const blocked = (): ForecastResult => {
      const j = r.demands.flatMap(ds => [...ds.awaiting.values()]).map(x => this.jobs.get(x)!).find(x => x.state === 'queued');
      return { blocked: j ? `${j.family}${j.variant ? ` ${j.variant}` : ''} @${j.arch}: ${j.blocked ?? 'it cannot start'}` : 'its jobs cannot start' };
    };
    let t = now;
    let idle = 0;
    for (let step = 0; step < 20_000 && r.state === 'active'; step++) {
      // what the scheduler starts and stops now; what it stops (preemption, a timeout) ends at once
      for (const a of this.schedule(t)) if (a.type === 'kill' && this.jobs.get(a.job)?.state === 'stopping') end(this.jobs.get(a.job)!, t);
      if (r.state !== 'active') break;
      const running = [...this.jobs.values()].filter(j => j.state === 'running' || j.state === 'stopping');
      for (const j of running) if (!due.has(j.id)) due.set(j.id, j.startedAt! + this.estimate(j));
      let next = Number.POSITIVE_INFINITY;
      for (const j of running) next = Math.min(next, due.get(j.id)!);
      const wake = this.nextWake(t);
      if (wake !== null) next = Math.min(next, wake);
      // nothing runs and nothing starts: the clock alone (aging, a drained host's return) may help, a few times
      idle = running.length ? 0 : idle + 1;
      if (!Number.isFinite(next) || idle > 50 || next - now > 7 * 86_400_000) return blocked();
      t = Math.max(t, next);
      for (const j of running) if (due.get(j.id)! <= t && (j.state === 'running' || j.state === 'stopping')) end(j, t);
    }
    if (r.state === 'active') return blocked();
    return { remainingMs: Math.max(0, r.finishedAt! - now), measured, configured, overrun };
  }

  /** forget requests that ended, and jobs that ended and nobody refers to, more than keepMs ago; and evidence older
   * than the policy's evidenceMaxAgeMs. A job that proved evidence still in use stays (its item lines are what a later
   * request that takes the evidence is judged by), without its dependents */
  prune(now: number, keepMs: number): { requests: number; jobs: number; evidence: number } {
    const before = now - keepMs;
    let requests = 0;
    let jobs = 0;
    let evidence = 0;
    const maxAge = this.policy.evidenceMaxAgeMs;
    const proving = new Set<string>();
    for (const [key, proven] of this.evidence) {
      for (const [it, p] of proven)
        if (maxAge && now - p.at > maxAge) {
          proven.delete(it);
          evidence++;
        } else proving.add(p.job);
      if (!proven.size) this.evidence.delete(key);
    }
    for (const [id, r] of this.requests)
      if (r.state !== 'active' && (r.finishedAt ?? now) < before) {
        this.requests.delete(id);
        requests++;
      }
    const needed = new Set<string>();
    for (const j of this.jobs.values()) if (j.state === 'queued') for (const a of j.after) needed.add(a);
    for (const [id, j] of this.jobs)
      if ((j.state === 'done' || j.state === 'cancelled') && (j.endedAt ?? now) < before && !needed.has(id) && !j.dependents.some(d => this.requests.has(d.request))) {
        if (proving.has(id)) j.dependents = [];
        else {
          this.jobs.delete(id);
          jobs++;
        }
      }
    this.log = this.log.filter(l => l.at >= before);
    return { requests, jobs, evidence };
  }

  private note(at: number, kind: string, text: string): void {
    this.log.push({ at, kind, text });
  }

  // ---------------------------------------------------------------- state as data

  /** everything the scheduler knows, as JSON: what a restart resumes from */
  snapshot(): unknown {
    const { onReport: _, ...state } = this as unknown as Record<string, unknown>;
    return encode(state);
  }

  static restore(snapshot: unknown): Scheduler {
    const s = new Scheduler([]);
    Object.assign(s, decode(snapshot));
    return s;
  }
}

function encode(v: unknown): unknown {
  if (v instanceof Map) return { $map: [...v].map(([k, x]) => [k, encode(x)]) };
  if (v instanceof Set) return { $set: [...v] };
  if (Array.isArray(v)) return v.map(encode);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined && typeof x !== 'function').map(([k, x]) => [k, encode(x)]));
  if (v === Number.POSITIVE_INFINITY) return { $inf: 1 };
  return v;
}

function decode(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(decode);
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (Array.isArray(o['$map'])) return new Map((o['$map'] as [unknown, unknown][]).map(([k, x]) => [k, decode(x)]));
    if (Array.isArray(o['$set'])) return new Set(o['$set'] as unknown[]);
    if (o['$inf']) return Number.POSITIVE_INFINITY;
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, decode(x)]));
  }
  return v;
}

export { estimateOf, seconds };
