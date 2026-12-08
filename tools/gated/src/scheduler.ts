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
import type { Action, Arch, Demand, Failure, HostSpec, ItemOutcome, ItemResult, Job, JobEnd, LedgerLine, LogLine, Policy, Proof, RequestSpec, RequestView } from './types.ts';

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
  /** a request reached its end, or its deadline (view.interim) */
  onReport: ((view: RequestView) => void) | null = null;

  constructor(hosts: HostSpec[], over: Partial<Policy> = {}, now = 0) {
    this.policy = makePolicy(over);
    for (const h of hosts) this.addHost(h, now);
  }

  // ---------------------------------------------------------------- hosts

  addHost(spec: HostSpec, now: number): void {
    this.hosts.set(spec.name, { spec, state: 'up', running: [], held: {}, infraStreak: 0, drainedUntil: 0, drainMs: this.policy.drainMs, probeAt: 0, busyCoreMs: 0, accountedAt: now, addedAt: now, slotHolders: [] });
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

  private busy(h: HostState): number {
    let n = 0;
    for (const id of h.running) n += Math.min(this.jobs.get(id)!.cores, h.spec.cores);
    return n;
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
          this.endRequest(o, 'superseded', now);
          this.note(now, 'supersede', `${o.id} superseded by ${id}`);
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
    for (const j of this.jobs.values()) if (j.createdFor === r.id && j.state === 'queued') work += j.cores * this.estimate(j);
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
    this.finishTag.set(who, r.tag + work / (this.policy.weights[r.spec.requester] ?? 1));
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

  /** cores a job leaves free on a host for requests more urgent than it */
  private headroom(h: HostState, j: Job, width: number, now: number): number {
    const p = this.policy.headroom;
    const rank = this.baseRank(j);
    if (!p.share || rank <= p.forRankAtMost) return 0;
    // work that an urgent job may stop at once is no obstacle to it
    if (j.preemptible && this.policy.preempt.enabled && rank >= p.fillRankAtLeast) return 0;
    if (p.windowMs > 0) {
      const last = this.lastUrgent.get(j.arch);
      if (last === undefined || now - last > p.windowMs) return 0;
    }
    const keep = Math.floor(h.spec.cores * p.share); // two of uu's twelve cores; none of bling's four
    return width > h.spec.cores - keep ? 0 : keep; // a job as wide as the host has it whole
  }

  private keyOf(d: Demand, tree: string): string {
    // a fingerprint that misses a part (`?`) says nothing about another tree: keyed by tree
    return `${d.family}|${d.variant}|${d.arch}|${this.policy.keyBy === 'tree' || d.inputs.endsWith('?') ? `tree:${tree}` : d.inputs}`;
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
    return !!h.spec.data?.includes(need) || h.spec.exclusive?.[need] !== undefined;
  }

  private perItem(d: Pick<Demand, 'family' | 'variant' | 'arch' | 'perItemMs'>): number {
    return this.history.get(`${d.family}|${d.variant}|${d.arch}`)?.perItemMs ?? d.perItemMs;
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
    const j: Job = { ...old, id: `j${++this.seq}`, items, state: 'queued', dependents: [], after: [], startedAt: undefined, endedAt: undefined, host: undefined, blocked: undefined, blockKind: undefined, stopReason: undefined, preemptAsked: false, replacedBy: undefined, avoid: [...old.avoid], ...patch };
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
    } else if (end.kind !== 'lost') {
      this.well(h, now);
    }
    // who pays: the requesters waiting for it, in equal parts
    const ran = now - j.startedAt!;
    const payers = [...new Set((j.dependents.length ? j.dependents.map(d => d.request) : [j.createdFor]).map(x => this.requesterOf(x)))];
    for (const p of payers) this.charge(p, (j.cores * ran) / payers.length, now);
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
    if (failed.length || rest.length) j.bad = true;

    if (j.confirmOf) {
      // the second run of items that failed: a pass now is a flake, never a pass
      for (const it of have) if (end.results[it] === 'pass') this.flaky.add(`${j.key}#${it}`);
      this.deliver(j, j.items, it =>
        end.results[it] === 'pass' ? { outcome: 'flaky', note: `failed in ${j.confirmOf}, passed in ${j.id} on the same inputs` } : { outcome: 'fail', note: have.has(it) ? `failed twice (${j.confirmOf}, ${j.id})` : `failed in ${j.confirmOf}; the confirming run did not finish` },
      );
    } else {
      const proven = this.evidence.get(j.key) ?? new Map<string, Proof>();
      this.evidence.set(j.key, proven);
      for (const it of have) if (end.results[it] === 'pass' && !this.flaky.has(`${j.key}#${it}`)) proven.set(it, { job: j.id, at: now, tree: j.tree });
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
    this.deliver(j, rest, () => ({ outcome: 'error', note: 'the runner reported no outcome for it' }));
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

  schedule(now: number): Action[] {
    this.expire(now);
    const reserved = new Map<Arch, Reservation>();
    // what each request still has queued, in core-milliseconds: among requests with equal tags the one with the
    // least left goes first
    const left = new Map<string, number>();
    for (const j of this.jobs.values()) if (j.state === 'queued') left.set(j.createdFor, (left.get(j.createdFor) ?? 0) + j.cores * this.estimate(j));
    const place = (j: Job): { tag: number; work: number; first: number } => {
      let best = { tag: Number.POSITIVE_INFINITY, work: 0, first: 0 };
      for (const d of j.dependents) {
        const r = this.requests.get(d.request)!;
        const work = left.get(r.id) ?? 0;
        if (r.tag < best.tag || (r.tag === best.tag && work < best.work)) best = { tag: r.tag, work, first: r.submittedAt };
      }
      return best;
    };
    const queue = [...this.jobs.values()]
      .filter(j => j.state === 'queued' && this.depsReady(j))
      .map(j => ({ j, rank: this.rankOf(j, now), ...place(j), est: this.estimate(j) }))
      .sort((a, b) => a.rank - b.rank || a.tag - b.tag || a.work - b.work || a.first - b.first || b.est - a.est || a.j.queuedAt - b.j.queuedAt);
    for (const { j } of queue) this.tryStart(j, now, reserved);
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

    const fits: { h: HostState; free: number; width: number; viaExtra: boolean }[] = [];
    const short: { h: HostState; width: number; keep: number }[] = [];
    let why = '';
    for (const h of hosts) {
      const width = Math.min(j.cores, h.spec.cores);
      const taken = j.needs.find(n => h.spec.exclusive?.[n] !== undefined && (h.held[n] ?? 0) >= h.spec.exclusive[n]!);
      if (taken) {
        why ||= `${taken} on ${h.spec.name} is held by ${h.running.filter(x => this.jobs.get(x)!.needs.includes(taken)).join(', ')}`;
        j.blockKind = 'resource';
        continue;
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
      } else free = h.spec.cores - this.busy(h);
      const keep = this.policy.slots ? 0 : this.headroom(h, j, width, now);
      if (free - keep < width) {
        short.push({ h, width, keep });
        continue;
      }
      const res = reserved.get(j.arch);
      if (res && res.host === h.spec.name && res.job !== j.id && now + est > res.at) {
        if (width > res.extra) {
          why ||= `would delay ${res.job}, which starts on ${h.spec.name} in about ${seconds(res.at - now)}`;
          j.blockKind = 'cores';
          continue;
        }
        fits.push({ h, free, width, viaExtra: true });
      } else fits.push({ h, free, width, viaExtra: false });
    }
    if (fits.length) {
      fits.sort((a, b) => b.free - a.free || (a.h.spec.name < b.h.spec.name ? -1 : 1));
      const { h, width, viaExtra } = fits[0]!;
      if (viaExtra) reserved.get(j.arch)!.extra -= width;
      this.account(h, now);
      if (h.drainedUntil) h.probeAt = now;
      j.state = 'running';
      j.host = h.spec.name;
      j.startedAt = now;
      j.blocked = undefined;
      j.blockKind = undefined;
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
      for (const { h, width: w, keep } of short) {
        const width = w + keep;
        let free = h.spec.cores - this.busy(h);
        let at = now;
        const ends = h.running.map(x => this.jobs.get(x)!).map(x => ({ at: Math.max(now, x.startedAt! + this.estimate(x)), cores: Math.min(x.cores, h.spec.cores) })).sort((a, b) => a.at - b.at);
        for (const e of ends) {
          if (free >= width) break;
          free += e.cores;
          at = e.at;
        }
        if (free >= width && (!best || at < best.at)) best = { job: j.id, host: h.spec.name, at, extra: free - width };
      }
      if (best) {
        if (this.policy.backfill && !this.policy.slots && !reserved.has(j.arch)) reserved.set(j.arch, best);
        return this.block(j, 'cores', `waiting for ${Math.min(j.cores, this.host(best.host).spec.cores)} cores on ${best.host}, free in about ${seconds(best.at - now)}`);
      }
    }
    return this.block(j, j.blockKind ?? 'cores', why || 'no host can take it now');
  }

  private block(j: Job, kind: NonNullable<Job['blockKind']>, why: string): false {
    j.blockKind = kind;
    j.blocked = why;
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
        const cores = Math.min(j.cores, h.spec.cores);
        const width = cores + this.headroom(h, j, cores, now); // what must be free for it to start
        const stopping = h.running.map(x => this.jobs.get(x)!).filter(x => x.state === 'stopping').reduce((n, x) => n + x.cores, 0);
        let got = h.spec.cores - this.busy(h) + stopping;
        const mine = this.baseRank(j);
        const victims = h.running
          .map(x => ({ x: this.jobs.get(x)!, rank: this.baseRank(this.jobs.get(x)!) }))
          .filter(({ x, rank }) => x.state === 'running' && x.preemptible && rank >= p.victimsRankAtLeast && rank > mine)
          .sort((a, b) => b.rank - a.rank || (a.x.preemptions ?? 0) - (b.x.preemptions ?? 0) || b.x.startedAt! - a.x.startedAt!)
          .map(({ x }) => x);
        const stop: Job[] = [];
        for (const v of victims) {
          if (got >= width) break;
          stop.push(v);
          got += v.cores;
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
    return {
      id,
      requester: r.spec.requester,
      task: r.spec.task,
      event: r.spec.event,
      tree: r.spec.tree,
      state: r.state,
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
    for (const ds of r.demands) {
      const deferred = new Set(ds.deferred);
      for (const item of ds.spec.items) {
        const res = ds.results.get(item);
        const outcome = res?.outcome ?? (deferred.has(item) ? 'deferred' : 'pending');
        out.push({ family: ds.spec.family, variant: ds.spec.variant, arch: ds.spec.arch, item, strength: ds.spec.strength, outcome, ...(res ? { via: res.via } : {}), ...(res?.note ? { note: res.note } : {}) });
      }
    }
    return out;
  }

  /** why a request is not done: one line per job it waits for */
  explain(id: string, now: number): string[] {
    const r = this.requests.get(id);
    if (!r) throw new Error(`no request ${id}`);
    if (r.state !== 'active') return [`${id} is ${r.state}${r.verdict ? `: ${r.verdict}` : ''}`];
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
    return lines;
  }

  /** forget requests that ended, and jobs that ended and nobody refers to, more than keepMs ago. Evidence stays */
  prune(now: number, keepMs: number): { requests: number; jobs: number } {
    const before = now - keepMs;
    let requests = 0;
    let jobs = 0;
    for (const [id, r] of this.requests)
      if (r.state !== 'active' && (r.finishedAt ?? now) < before) {
        this.requests.delete(id);
        requests++;
      }
    const needed = new Set<string>();
    for (const j of this.jobs.values()) if (j.state === 'queued') for (const a of j.after) needed.add(a);
    for (const [id, j] of this.jobs)
      if ((j.state === 'done' || j.state === 'cancelled') && (j.endedAt ?? now) < before && !needed.has(id) && !j.dependents.some(d => this.requests.has(d.request))) {
        this.jobs.delete(id);
        jobs++;
      }
    this.log = this.log.filter(l => l.at >= before);
    return { requests, jobs };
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
