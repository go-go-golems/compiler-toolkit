// sim.ts — a cluster that exists only in time: a virtual clock, hosts that run jobs for as long as the model says,
// and faults on request. It drives the real scheduler (src/scheduler.ts) exactly as a real driver would: actions out,
// job ends and host changes in. Nothing here is random unless seeded, so a scenario gives the same run every time.

import { Scheduler } from '../src/scheduler.ts';
import type { HostSpec, Job, Outcome, Policy, RequestSpec, RequestView } from '../src/types.ts';

/** how the simulated world answers; every part optional */
export interface World {
  /** an item's outcome when a job runs it (default: pass) */
  outcome?(job: Job, item: string, host: string): Outcome;
  /** an infrastructure error instead of a run: the job ends after a few seconds without outcomes */
  infra?(job: Job, host: string, now: number): string | null;
  /** real time as a multiple of the declared time (default 1) */
  factor?(job: Job, host: string, load: number): number;
  /** the job never ends by itself */
  hangs?(job: Job, host: string): boolean;
  /** the lockfile of a tree: node_modules is provisioned once per host and lockfile */
  lockOf?(tree: string): string;
}

export interface SimOptions {
  /** bringing a tree to a host the first time */
  treeMs?: number;
  /** npm ci the first time a host sees a lockfile */
  depsMs?: number;
  /** from the kill to the job's end */
  killMs?: number;
  /** how long an infrastructure error takes to show */
  infraMs?: number;
}

/** one stretch of a job on a host, for the reports */
export interface Run {
  job: string;
  family: string;
  variant: string;
  host: string;
  cores: number;
  items: number;
  start: number;
  end: number | null;
  how: string;
  requesters: string[];
  /** more than 1 when the host had more jobs' worth of cores asked of it than it has: every job ran that much slower */
  slow: number;
}

interface Event {
  at: number;
  seq: number;
  wake: boolean;
  run: () => void;
  off?: boolean;
}

interface Running {
  job: Job;
  host: string;
  /** when its work starts, after the tree and node_modules are there */
  begin: number;
  fixed: number;
  per: number;
  end: Event | null;
  run: Run;
  /** it will never report anything */
  hung?: boolean;
}

const WEEK = 7 * 24 * 3_600_000;

const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

export class Sim {
  now = 0;
  sched: Scheduler;
  world: World;
  runs: Run[] = [];
  /** every final report, in the order they came */
  reports: RequestView[] = [];
  /** reports a deadline produced */
  interim: RequestView[] = [];
  private opts: Required<SimOptions>;
  private events: Event[] = [];
  private seq = 0;
  private running = new Map<string, Running>();
  private ready = new Map<string, number>();
  private wakes = new Set<number>();
  private watchers = new Map<string, ((v: RequestView) => void)[]>();

  constructor(hosts: HostSpec[], policy: Partial<Policy> = {}, world: World = {}, opts: SimOptions = {}) {
    this.sched = new Scheduler(hosts, policy);
    this.world = world;
    this.opts = { treeMs: 2_000, depsMs: 45_000, killMs: 1_000, infraMs: 3_000, ...opts };
    this.listen();
  }

  private listen(): void {
    this.sched.onReport = v => {
      if (v.interim) {
        this.interim.push(v);
        return;
      }
      this.reports.push(v);
      const fns = this.watchers.get(v.id) ?? [];
      this.watchers.delete(v.id);
      for (const fn of fns) this.at(this.now, () => fn(v)); // after the scheduler has finished what it is doing
    };
  }

  // ---------------------------------------------------------------- the script's side

  /** run fn at time t (milliseconds) */
  at(t: number, fn: () => void, wake = false): Event {
    const e: Event = { at: Math.max(t, this.now), seq: this.seq++, wake, run: fn };
    let i = this.events.length;
    while (i > 0 && (this.events[i - 1]!.at > e.at || (this.events[i - 1]!.at === e.at && this.events[i - 1]!.seq > e.seq))) i--;
    this.events.splice(i, 0, e);
    return e;
  }

  after(dt: number, fn: () => void): Event {
    return this.at(this.now + dt, fn);
  }

  submit(spec: RequestSpec, done?: (v: RequestView) => void): string {
    const id = this.sched.submit(spec, this.now);
    const r = this.reports.find(v => v.id === id);
    if (done) {
      if (r) this.at(this.now, () => done(r));
      else this.watchers.set(id, [...(this.watchers.get(id) ?? []), done]);
    }
    return id;
  }

  loseHost(name: string): void {
    for (const [id, r] of this.running)
      if (r.host === name) {
        if (r.end) r.end.off = true;
        r.run.end = this.now;
        r.run.how = 'lost';
        this.running.delete(id);
      }
    this.sched.hostLost(name, this.now);
  }

  returnHost(name: string): void {
    this.sched.hostBack(name, this.now);
  }

  addHost(spec: HostSpec): void {
    this.sched.addHost(spec, this.now);
  }

  /** the scheduler process dies and a new one starts from its last snapshot; the hosts' jobs keep running */
  restartScheduler(): void {
    const snapshot = JSON.parse(JSON.stringify(this.sched.snapshot())) as unknown;
    this.sched = Scheduler.restore(snapshot);
    this.listen();
  }

  /** run until nothing is left to happen, or until `until` */
  run(until = Number.POSITIVE_INFINITY): this {
    this.pump();
    for (;;) {
      const next = this.events[0];
      if (!next || next.at > until || next.at > WEEK) break; // a request that can never end must not run the clock for ever
      const active = [...this.sched.requests.values()].some(r => r.state === 'active');
      if (!active && !this.events.some(e => !e.wake && !e.off)) break;
      this.events.shift();
      if (next.off) continue;
      this.now = next.at;
      next.run();
      this.pump();
    }
    if (Number.isFinite(until) && this.now < until) this.now = until;
    return this;
  }

  // ---------------------------------------------------------------- the hosts' side

  private pump(): void {
    for (let guard = 0; guard < 1000; guard++) {
      const actions = this.sched.schedule(this.now);
      if (!actions.length) break;
      for (const a of actions) {
        if (a.type === 'start') this.start(a.job, a.host);
        else if (a.type === 'kill') this.kill(a.job, a.reason);
        // a resize changes no simulated duration: the scenarios measure the scheduler, not the runners
      }
    }
    const w = this.sched.nextWake(this.now);
    if (w !== null && !this.wakes.has(w)) {
      this.wakes.add(w);
      this.at(w, () => this.wakes.delete(w), true);
    }
  }

  private load(host: string): number {
    let busy = 0;
    for (const r of this.running.values()) if (r.host === host) busy += r.job.cores;
    return busy / this.sched.hosts.get(host)!.spec.cores;
  }

  private start(job: Job, host: string): void {
    const requesters = [...new Set(job.dependents.map(d => this.sched.requests.get(d.request)!.spec.requester))];
    const run: Run = { job: job.id, family: job.family, variant: job.variant, host, cores: job.cores, items: job.items.length, start: this.now, end: null, how: 'running', requesters, slow: 1 };
    this.runs.push(run);
    const rec: Running = { job, host, begin: this.now, fixed: 0, per: 0, end: null, run };
    this.running.set(job.id, rec);
    const broken = this.world.infra?.(job, host, this.now) ?? null;
    if (broken) {
      rec.end = this.at(this.now + this.opts.infraMs, () => this.finish(job.id, 'infra', { kind: 'infra', results: {}, error: broken }));
      return;
    }
    // the tree and node_modules arrive once per host; jobs that start meanwhile wait for the same arrival
    const need = (what: string, ms: number): number => {
      const k = `${host}|${what}`;
      if (!this.ready.has(k)) this.ready.set(k, this.now + ms);
      return this.ready.get(k)!;
    };
    rec.begin = Math.max(this.now, need(`tree|${job.tree}`, this.opts.treeMs), need(`deps|${this.world.lockOf?.(job.tree) ?? 'lock'}`, this.opts.depsMs));
    const load = this.load(host);
    const jitter = 1 + ((hash(job.id) % 7) - 3) / 100;
    run.slow = Math.max(1, load); // more jobs' worth than cores: they share them, and all slow down
    const f = (this.world.factor?.(job, host, load) ?? 1) * run.slow * jitter;
    rec.fixed = job.fixedMs * f;
    rec.per = job.perItemMs * f;
    if (this.world.hangs?.(job, host)) {
      rec.hung = true;
      return;
    }
    rec.end = this.at(rec.begin + rec.fixed + rec.per * job.items.length, () => this.finish(job.id, 'done', { kind: 'done', results: this.outcomes(rec, job.items.length), ms: this.now - rec.begin }));
  }

  private outcomes(rec: Running, n: number): Record<string, Outcome> {
    const out: Record<string, Outcome> = {};
    for (const item of rec.job.items.slice(0, n)) out[item] = this.world.outcome?.(rec.job, item, rec.host) ?? 'pass';
    return out;
  }

  private kill(id: string, reason: string): void {
    const rec = this.running.get(id);
    if (!rec) return;
    if (rec.end) rec.end.off = true;
    // what it had finished when it was stopped is kept
    const worked = this.now - rec.begin - rec.fixed;
    const n = rec.per > 0 ? Math.max(0, Math.min(rec.job.items.length, Math.floor(worked / rec.per))) : worked >= 0 ? rec.job.items.length : 0;
    const results = rec.hung || !(rec.fixed || rec.per) ? {} : this.outcomes(rec, n);
    rec.end = this.at(this.now + this.opts.killMs, () => this.finish(id, reason, { kind: 'stopped', results }));
  }

  private finish(id: string, how: string, end: Parameters<Scheduler['jobEnded']>[1]): void {
    const rec = this.running.get(id);
    if (!rec) return;
    this.running.delete(id);
    rec.run.end = this.now;
    rec.run.how = how;
    this.sched.jobEnded(id, end, this.now);
  }
}

export { hash };
