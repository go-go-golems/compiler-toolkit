// remote.ts — the server's driver (CTK-029 design §6.3): the scheduler with a real clock, and one executor per host
// (hostd.ts) at the other end of a link of JSON lines. uu's executor is the server's child; another host's dials in
// (attach.ts). The driver
//
//   - before it submits a request: lists the items of its suites on a host, in the request's tree (a suite's items are
//     its one coarse item until then: design §6.2), and asks the hosts which data the request needs they have;
//   - starts and stops jobs (each pinned to cores of its host's list), and receives each finished item's line as the
//     job writes it, so a stopped or lost job keeps the items it finished;
//   - turns a job's end into the scheduler's JobEnd: a runner's outcomes as they are (`skip` is a pass: the item does
//     not apply there), `stopped` only when the scheduler asked, otherwise lost;
//   - keeps the cores of a shared host (bling) to what its load leaves (design §6.5), from the executor's samples,
//     every 10 s;
//   - calls a host lost 45 s after its link closed (it takes no new jobs meanwhile), and when it is back, reconciles
//     what its executor reports with what the scheduler thinks runs there;
//   - persists its state: the scheduler's snapshot() after every change (at most once a second), each job's item
//     lines in a file of their own;
//   - tells the dashboard (dash.ts) what changed, through `emit`: a job queued, started, a line, ended; a request
//     submitted or ended; a host connected, lost, a load sample. It keeps, for the dashboard's history, the cores each
//     job held (with the snapshot, until the job is pruned) and each host's load from other work (two days).
//
// Evidence reuse across trees (design §6.6, §7 phase 6) is on: the scheduler runs REUSE (keyed by the demands' input
// fingerprints, a 5% audit at `pr`, a 7-day expiry), and every suite's job runs enforced (in a copy of its declared
// inputs, traced: tools/gate/job.ts). A job's item lines count only when its end says the run was enforced and read
// nothing outside its inputs; otherwise they are dropped and the items run again (an agent killed outright, a lost
// host), or, when it read outside, every item fails, naming the files. The hosts' toolchains, from their executors'
// hello, go to the planner on the client (`toolchains`), so that the fingerprints are comparable across trees.

import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { Recorder } from './db.ts';
import type { Usage } from './db.ts';
import { Cores } from '../lock.ts';
import { sourceLine } from './render.ts';
import type { ToolVersions } from '../inputs.ts';
import { ITEM_SCHEMA } from '../records.ts';
import { policy as makePolicy, REUSE } from './policy.ts';
import { Scheduler } from './scheduler.ts';
import { UseModel } from './use.ts';
import { p90Threads } from './usage.ts';
import type { Arch, Demand, HostSpec, ItemEnd, Job, JobEnd, Policy, RequestSpec, RequestView } from './types.ts';
import type { HostFacts, JobFacts } from './dash.ts';
import type { Suite } from '../types.ts';

export interface Link {
  send(o: object): void;
  close(): void;
}

export interface RemoteHost {
  spec: HostSpec;
  /** the CPU list of each of its cores (hosts.ts `cores`): a job runs pinned to as many as it is wide */
  cpus: string[];
  /** other projects share it: the cores it may use follow its load */
  shared?: boolean;
}

export interface RemoteOptions {
  hosts: RemoteHost[];
  /** a directory: scheduler.json, lines/ */
  state: string;
  policy?: Partial<Policy>;
  /** how long a host's link may be gone before its jobs run elsewhere (default 45 s) */
  lostAfterMs?: number;
  /** the host whose executor lists items (default: the first) */
  lister?: string;
  /** run every suite's job enforced, and take items only from enforced ends (default true; false only in tests of
   * trees without declarations) */
  enforce?: boolean;
  log?: (line: string) => void;
  /** the job database (db.ts, CTK-037): a SQLite file the server records every request, job, wait, item, end and
   * sample in; absent: nothing is recorded */
  db?: string;
}

/** a job's end as job.ts writes it */
export interface EndFile {
  exit: number | null;
  signal: string | null;
  timedOut: boolean;
  ms: number;
  stopped?: boolean;
  infra?: string;
  /** it could not run for a reason in its tree (a fetch failed): CTK-033 B2 */
  setup?: string;
  error?: string;
  /** enforced (tools/gate/job.ts): its copy's size, traced */
  enforced?: { files: number; traced: boolean };
  /** enforced: the files of the tree it read outside its declared inputs */
  outside?: string[];
  /** enforcement was asked; the suite declares why it cannot be */
  unenforced?: string;
  /** the runner failed as a process: the first line of its output that looks like an error (job.ts, CTK-035) */
  firstError?: string;
  /** what its host measured of its process tree (hostd.ts, CTK-037): added by the executor, not by job.ts */
  usage?: Usage;
}

/** `gate log` (CTK-033 C1): one job's part of a request's failures, or of a demand asked for by name: the items that did
 * not pass with what their records say, and the end of the job's log, read by its host's executor */
export interface LogPart {
  suite: string;
  arch: string;
  strength: string;
  /** null: no job ran them (the demand could not run anywhere, or they are still pending) */
  job: string | null;
  host: string | null;
  /** the job's directory under its host's root (`gated/jobs/<server id>-<job>`) */
  dir: string | null;
  items: { item: string; outcome: string; error?: string }[];
  /** its log's last lines (null: none to show, `why` says why) */
  log: string[] | null;
  why?: string;
}

/** what a client needs to judge a request (verdict.ts): per demand, its items' lines and its jobs' ends */
export interface DemandRecords {
  family: string;
  variant: string;
  arch: string;
  suite?: string;
  /** the suite as the request was submitted with it (its demand's `run.suite`): what it is judged by, whatever the
   * judging checkout's configuration says now (CTK-033 B3); absent for a request from before */
  submitted?: Suite;
  strength: string;
  items: number;
  /** items the budget left out (recommended work) */
  deferred?: number;
  /** each item's ctk-records/2 line, from the job that proved or ran it (absent: no outcome) */
  lines: Record<string, unknown>[];
  /** `dir`: the job's directory on its host, under the host's root (`gated/jobs/<server id>-<job>`, hostd.ts);
   * `unreported`: how many of the demand's items it ran to its end without reporting (CTK-035) */
  jobs: ({ id: string } & Partial<EndFile> & { host?: string; dir?: string; neighbours?: Job['neighbours']; unreported?: number })[];
}

interface HostRt {
  cfg: RemoteHost;
  link: Link | null;
  cores: Cores;
  load?: { load: number[]; nproc: number; at: number };
  /** the cores other work used, sampled at most every 30 s, two days (the dashboard's band under a shared host) */
  others: { at: number; cores: number }[];
  /** the versions its jobs run with, from its executor's hello */
  toolchain?: ToolVersions;
  lostTimer?: NodeJS.Timeout;
  pending: Map<number, (m: Record<string, unknown>) => void>;
}

const OUTCOME: Record<string, ItemEnd> = { pass: 'pass', skip: 'pass', fail: 'fail', timeout: 'timeout', error: 'error', 'not-run': 'not-run' };

/** items with their measured times longest first; those never measured first of all (a new test file may be long), in
 * their listed order. The sort is stable, so equal times keep the lister's order (CTK-JS-010) */
export function longestFirst(items: string[], ms: Map<string, number>): string[] {
  return items
    .map((it, k) => ({ it, k, ms: ms.get(it) }))
    .sort((a, b) => (a.ms === undefined ? -Infinity : -a.ms) - (b.ms === undefined ? -Infinity : -b.ms) || a.k - b.k)
    .map(x => x.it);
}

export class Remote {
  sched: Scheduler;
  readonly serverId: string;
  private o: RemoteOptions;
  private hosts = new Map<string, HostRt>();
  private lines = new Map<string, Map<string, Record<string, unknown>>>();
  private ends = new Map<string, EndFile & { host: string }>();
  private cpusOf = new Map<string, number[]>();
  /** the host's cores each job held, kept after its end for the dashboard's lanes (until the job is pruned) */
  private coresHeld = new Map<string, number[]>();
  /** item lines a minute: minute -> lines */
  private perMinute = new Map<number, number>();
  private watchers = new Set<(kind: string, payload: unknown) => void>();
  readonly startedAt = Date.now();
  private killAsked = new Set<string>();
  /** what each family was measured to use on each host: from the database at the start, then from each job's end */
  private measured = new UseModel();
  private waiting = new Map<string, ((v: RequestView) => void)[]>();
  private done = new Map<string, RequestView>();
  private timer: NodeJS.Timeout | null = null;
  private saveTimer: NodeJS.Timeout | null = null;
  private pruneTimer: NodeJS.Timeout;
  private re = 0;
  private closed = false;
  private log: (line: string) => void;
  /** the job database's writer (db.ts), or null */
  readonly db: Recorder | null;

  constructor(o: RemoteOptions) {
    this.o = o;
    this.log = o.log ?? (() => {});
    mkdirSync(join(o.state, 'lines'), { recursive: true });
    const snap = join(o.state, 'scheduler.json');
    const now = Date.now();
    if (existsSync(snap)) {
      const s = JSON.parse(readFileSync(snap, 'utf8')) as { serverId: string; scheduler: unknown };
      this.serverId = s.serverId;
      this.sched = Scheduler.restore(s.scheduler);
      for (const [id, c] of Object.entries((s as { cores?: Record<string, number[]> }).cores ?? {})) this.coresHeld.set(id, c);
      // the policy is the code's, not the snapshot's
      this.sched.policy = makePolicy({ ...REUSE, ...o.policy });
      this.log(`restored ${this.sched.requests.size} requests and ${this.sched.jobs.size} jobs from ${snap}`);
    } else {
      this.serverId = randomBytes(3).toString('hex');
      this.sched = new Scheduler([], { ...REUSE, ...o.policy }, now);
    }
    this.sched.onReport = v => {
      if (v.interim) return;
      this.done.set(v.id, v);
      for (const fn of this.waiting.get(v.id) ?? []) fn(v);
      this.waiting.delete(v.id);
      this.emit('request', { id: v.id, what: 'ended', verdict: v.verdict });
    };
    for (const h of o.hosts) {
      const old = this.sched.hosts.get(h.spec.name);
      if (old) old.spec = { ...h.spec, data: [...new Set([...(h.spec.data ?? []), ...(old.spec.data ?? [])])] };
      else this.sched.addHost(h.spec, now);
      this.hosts.set(h.spec.name, { cfg: h, link: null, cores: new Cores(h.cpus), pending: new Map(), others: [] });
      // no executor yet: running jobs (from before a restart) keep their place until it reports or the time is up
      const st = this.sched.hosts.get(h.spec.name)!;
      this.sched.setCapacity(h.spec.name, 0, now, 'its executor is not connected');
      if (st.running.length) {
        for (const id of st.running) this.reload(id);
        this.armLost(h.spec.name);
      } else this.sched.hostLost(h.spec.name, now);
    }
    this.pruneTimer = setInterval(() => this.prune(), 3_600_000);
    this.pruneTimer.unref();
    this.db = o.db ? new Recorder(o.db, { log: this.log }) : null;
    if (this.db?.active) {
      const t0 = Date.now();
      this.db.begin(this.serverId, this.sched, join(o.state, 'lines'), id => this.coresHeld.get(id), now);
      this.log(`db: recording into ${o.db} (${Date.now() - t0} ms to begin)`);
      // what each family was measured to use (CTK-040 design §3.3): the scheduler's charges
      try {
        const t1 = Date.now();
        this.measured = UseModel.fromDb(o.db!);
        this.log(`db: measured use of ${this.measured.size} families on their hosts (${Date.now() - t1} ms)`);
      } catch (e) {
        this.log(`db: no measured use (${(e as Error).message}): every job is charged its width`);
      }
    }
    this.sched.use = (family, variant, host) => this.measured.get(family, variant, host);
    this.save();
  }

  // ---------------------------------------------------------------- executors

  /** an executor's link: its events come through `event` */
  attach(name: string, link: Link): void {
    const h = this.hosts.get(name);
    if (!h) throw new Error(`no host ${name} (${[...this.hosts.keys()].join(', ')})`);
    if (h.link && h.link !== link) h.link.close();
    h.link = link;
    this.log(`${name}: executor connected`);
    this.emit('host', { name, what: 'connected' });
  }

  detach(name: string, link: Link): void {
    const h = this.hosts.get(name);
    if (!h || h.link !== link) return;
    h.link = null;
    for (const fn of h.pending.values()) fn({ error: `${name}'s executor went away` });
    h.pending.clear();
    this.log(`${name}: executor gone; lost in ${Math.round((this.o.lostAfterMs ?? 45_000) / 1000)} s unless it is back`);
    this.sched.setCapacity(name, 0, Date.now(), 'its executor is not connected');
    this.armLost(name);
    this.emit('host', { name, what: 'gone' });
    this.pump();
  }

  private armLost(name: string): void {
    const h = this.hosts.get(name)!;
    clearTimeout(h.lostTimer);
    h.lostTimer = setTimeout(() => this.lose(name), this.o.lostAfterMs ?? 45_000);
    h.lostTimer.unref();
  }

  /** the host is gone: its jobs end as lost with the items they finished, and the rest runs again */
  private lose(name: string): void {
    const h = this.hosts.get(name)!;
    if (h.link) return;
    const st = this.sched.hosts.get(name)!;
    const now = Date.now();
    for (const id of [...st.running]) this.endJob(this.sched.jobs.get(id)!, { kind: 'lost', error: `${name} was lost (its executor did not come back)` });
    this.sched.hostLost(name, now);
    this.log(`${name}: lost`);
    this.emit('host', { name, what: 'lost' });
    this.pump();
  }

  /** an event from a host's executor */
  event(name: string, m: Record<string, unknown>): void {
    const h = this.hosts.get(name);
    if (!h || this.closed) return;
    switch (m['ev']) {
      case 'hello':
        return this.hello(name, h, m as { jobs: { id: string; state: string }[]; nproc: number; toolchain?: ToolVersions });
      case 'item': {
        const j = this.jobOf(String(m['id']));
        if (!j) return;
        let rec: Record<string, unknown>;
        try {
          rec = JSON.parse(String(m['line'])) as Record<string, unknown>;
        } catch {
          return;
        }
        const item = rec['item'];
        if (typeof item !== 'string') return;
        const seen = this.lines.get(j.id) ?? new Map<string, Record<string, unknown>>();
        this.lines.set(j.id, seen);
        if (seen.has(item)) return; // the first line per item counts; a reconnecting executor sends them again
        seen.set(item, rec);
        appendFileSync(join(this.o.state, 'lines', `${j.id}.jsonl`), `${JSON.stringify(rec)}\n`);
        this.db?.item(j.id, rec, Date.now());
        const minute = Math.floor(Date.now() / 60_000);
        this.perMinute.set(minute, (this.perMinute.get(minute) ?? 0) + 1);
        this.emit('job', { id: j.id, what: 'item' });
        return;
      }
      case 'end': {
        const hid = String(m['id']);
        const j = this.jobOf(hid);
        h.link?.send({ op: 'forget', id: hid });
        if (!j || j.host !== name || (j.state !== 'running' && j.state !== 'stopping')) return;
        const end = m['end'] as EndFile;
        this.ends.set(j.id, { ...end, host: name });
        writeFileSync(join(this.o.state, 'lines', `${j.id}.end.json`), JSON.stringify({ ...end, host: name }));
        const asked = this.killAsked.has(j.id);
        const kind: JobEnd['kind'] = end.infra ? 'infra' : end.setup ? 'setup' : end.stopped ? (asked ? 'stopped' : 'lost') : 'done';
        // how it ended, for the items it left without an outcome (the scheduler's `did not report: …`, CTK-035)
        const error = end.infra ?? end.setup ?? end.error ?? (end.outside?.length ? `read outside its inputs: ${end.outside.slice(0, 5).join(', ')}` : undefined) ?? (end.exit !== 0 && end.exit !== null ? `exited ${end.exit}` : end.signal && !asked ? `killed by ${end.signal}` : undefined);
        this.endJob(j, { kind, ms: end.ms, ...(error ? { error } : {}), ...(end.firstError ? { firstError: end.firstError } : {}) }, end);
        this.pump();
        return;
      }
      case 'load': {
        h.load = { load: m['load'] as number[], nproc: Number(m['nproc']), at: Number(m['at']) };
        this.sampleOthers(name, h);
        const num = (k: string): number | undefined => (typeof m[k] === 'number' ? (m[k] as number) : undefined);
        // CPU pressure (CTK-044 design §5.2): the run-queue wait on the gate's CPUs pauses the overcommit; the host's PSI is
        // recorded beside it
        const cpuWait = num('cpuWait') ?? null;
        const cpuSome = num('cpuSome') ?? null;
        const wasPaused = this.sched.hosts.get(name)?.paused;
        const wasMeasuring = this.sched.hosts.get(name)?.measuring;
        if (typeof m['timingLock'] === 'boolean') this.sched.setMeasuring(name, m['timingLock'], Date.now());
        this.sched.setSignals(name, { cpuWait, cpuSome, ...(num('memTotalKb') !== undefined ? { memTotalKb: num('memTotalKb')! } : {}), ...(num('memAvailKb') !== undefined ? { memAvailKb: num('memAvailKb')! } : {}) }, Date.now());
        if (this.db) {
          const running = (this.sched.hosts.get(name)?.running ?? []).map(id => this.sched.jobs.get(id)).filter((j): j is Job => !!j);
          const charged = Math.round(running.reduce((n, j) => n + (j.charge ?? j.width ?? 0), 0) * 100) / 100;
          this.db.load(name, h.load.at, h.load.load, h.load.nproc, running.reduce((n, j) => n + (j.width ?? 0), 0), running.length, { busy: num('busy'), busyGate: num('busyGate'), gateCpus: num('gateCpus'), slots: num('slots'), cpuSome, cpuWait, memAvailKb: num('memAvailKb'), memTotalKb: num('memTotalKb'), charged });
        }
        // the pressure fell, or memory was freed: queued jobs may fit now
        if (wasPaused !== this.sched.hosts.get(name)?.paused || wasMeasuring !== this.sched.hosts.get(name)?.measuring || num('memAvailKb') !== undefined) this.pump();
        if (h.cfg.shared && h.link) this.follow(name, h);
        this.emit('host', { name, what: 'load' });
        return;
      }
      case 'timing': {
        // the host's timing lock changed (hostd.ts watchLock): the quiet rule follows the measurement (CTK-040 §3.6)
        this.sched.setMeasuring(name, m['held'] === true, Date.now());
        this.pump();
        this.emit('host', { name, what: 'timing' });
        return;
      }
      case 'usage': {
        // a running job's samples of its process tree (hostd.ts): CPU, resident memory, processes
        const j = this.jobOf(String(m['id']));
        if (j && Array.isArray(m['samples'])) this.db?.usage(j.id, m['samples'] as Usage['samples']);
        return;
      }
      case 'listed':
      case 'has':
      case 'trees':
      case 'tail':
      case 'error': {
        const fn = h.pending.get(m['re'] as number);
        if (fn) {
          h.pending.delete(m['re'] as number);
          fn(m);
        } else if (m['ev'] === 'error') this.log(`${name}: ${String(m['error'])}`);
        return;
      }
    }
  }

  private hello(name: string, h: HostRt, m: { jobs: { id: string; state: string }[]; nproc: number; toolchain?: ToolVersions }): void {
    clearTimeout(h.lostTimer);
    if (m.toolchain) h.toolchain = m.toolchain;
    const now = Date.now();
    const st = this.sched.hosts.get(name)!;
    if (st.state === 'lost') this.sched.hostBack(name, now);
    const reported = new Set<string>();
    for (const r of m.jobs) {
      const j = this.jobOf(r.id);
      if (j && j.host === name && (j.state === 'running' || j.state === 'stopping')) {
        reported.add(j.id);
        continue;
      }
      // not ours any more (it was called lost and its items run elsewhere): stop it, and forget it once it ends
      h.link?.send({ op: 'kill', id: r.id });
      if (r.state === 'ended') h.link?.send({ op: 'forget', id: r.id });
    }
    for (const id of [...st.running]) if (!reported.has(id)) this.endJob(this.sched.jobs.get(id)!, { kind: 'lost', error: `${name}'s executor does not know it` });
    this.sched.setCapacity(name, null, now);
    if (h.cfg.shared && h.load) this.follow(name, h);
    this.log(`${name}: executor ready (${m.jobs.length} job directories, ${reported.size} still ours)`);
    this.emit('host', { name, what: 'ready' });
    this.pump();
  }

  /** the cores other work used: the load average beyond the cores of our running jobs, kept for the dashboard */
  private sampleOthers(name: string, h: HostRt): void {
    const st = this.sched.hosts.get(name)!;
    const ours = st.running.reduce((n, id) => n + (this.sched.jobs.get(id)!.width ?? 0), 0);
    const at = Date.now();
    const cores = Math.round(Math.max(0, (h.load!.load[0] ?? 0) - ours) * 10) / 10;
    const lastAt = h.others[h.others.length - 1]?.at ?? 0;
    if (at - lastAt < 30_000) return;
    h.others.push({ at, cores });
    while (h.others.length && h.others[0]!.at < at - 2 * 86_400_000) h.others.shift();
  }

  /** a shared host: what its other work leaves, from its last load sample (at most 10 s old) */
  private follow(name: string, h: HostRt): void {
    const st = this.sched.hosts.get(name)!;
    const ours = st.running.reduce((n, id) => n + (this.sched.jobs.get(id)!.width ?? 0), 0);
    const others = Math.max(0, (h.load!.load[0] ?? 0) - ours);
    const free = Math.floor(h.load!.nproc - others);
    const before = this.sched.capacity(name);
    this.sched.setCapacity(name, free >= st.spec.cores ? null : Math.max(0, free), Date.now(), `load ${(h.load!.load[0] ?? 0).toFixed(1)} of ${h.load!.nproc} CPUs, ${ours} cores of it ours`);
    if (this.sched.capacity(name) !== before) this.pump();
  }

  /** ask a host's executor something and wait for its answer */
  private ask(name: string, m: object, timeoutMs = 300_000): Promise<Record<string, unknown>> {
    const h = this.hosts.get(name);
    if (!h?.link) return Promise.reject(new Error(`${name}'s executor is not connected`));
    const re = ++this.re;
    return new Promise((ok, fail) => {
      const t = setTimeout(() => {
        h.pending.delete(re);
        fail(new Error(`${name} did not answer within ${timeoutMs / 1000} s`));
      }, timeoutMs);
      h.pending.set(re, a => {
        clearTimeout(t);
        if (a['ev'] === 'error' || (a['error'] && !a['ev'])) fail(new Error(String(a['error'])));
        else ok(a);
      });
      h.link!.send({ ...m, re });
    });
  }

  // ---------------------------------------------------------------- jobs

  private hostId(j: Job): string {
    return `${this.serverId}-${j.id}`;
  }

  private jobOf(hostId: string): Job | undefined {
    const p = `${this.serverId}-`;
    return hostId.startsWith(p) ? this.sched.jobs.get(hostId.slice(p.length)) : undefined;
  }

  private start(j: Job, host: string): void {
    const h = this.hosts.get(host)!;
    if (!h.link) {
      this.endJob(j, { kind: 'lost', error: `${host}'s executor is not connected` });
      return;
    }
    if (!j.run) {
      this.endJob(j, { kind: 'infra', error: 'the job carries no run (the gate in the tree, its suite as configured): a client from before .gate.d/' });
      return;
    }
    const got = h.cores.take(Math.max(1, j.width ?? j.cores));
    this.cpusOf.set(j.id, got.ids);
    this.coresHeld.set(j.id, got.ids);
    this.emit('job', { id: j.id, what: 'started', host });
    const argv = j.params?.['argv'] ? (JSON.parse(j.params['argv']) as string[]) : undefined;
    // a command runs whole (a timed run), unless it is a runner of the job contract (a campaign's: `runner: items`)
    const coarse = argv ? j.params?.['runner'] !== 'items' : !j.suite || (j.items.length === 1 && j.items[0] === j.suite);
    // with overcommit, a job floats over the host's gate CPUs and the kernel spreads its threads (CTK-040 design §3.5), on
    // every host (CTK-044 design §5.1: pinned to its own cores on bling, a job's processes queued there while the gate's
    // other CPUs idled, and an elastic job could not grow past them); the cores taken stay its lanes on the dashboard
    const float = this.sched.policy.overcommit.enabled;
    h.link.send({ op: 'start', job: { id: this.hostId(j), tree: j.tree, run: j.run, ...(j.suite && !argv ? { suite: j.suite } : {}), ...(argv ? { argv } : {}), items: j.items, coarse, cpus: float ? h.cores.all : got.cpus, ...(j.upTo ? { workers: j.workers ?? j.cores, ...(j.batch ? { batch: j.batch } : {}) } : {}), timeoutMs: j.timeoutMs, ...(j.params?.['commit'] ? { commit: j.params['commit'] } : {}), ...(this.enforced(j) ? { enforce: true } : {}), ...(j.slot !== undefined ? { slot: j.slot } : {}) } });
    if (j.neighbours) {
      // a timed job: the host's load at its start, as fresh as the last sample
      h.link.send({ op: 'sample' });
      if (h.load) j.neighbours.start.load = h.load.load;
    }
  }

  /** a job run enforced: a suite's, and a campaign runner's (its run carries its declared inputs); a timed run's
   * command declares none and runs in its tree */
  private enforced(j: Job): boolean {
    return this.o.enforce !== false && ((!!j.suite && !j.params?.['argv']) || !!j.run?.inputs);
  }

  /** whether a job's passes are evidence other requests may take: only when it ran enforced and read nothing outside
   * its inputs, or its suite declares why it cannot be enforced (its fingerprint then covers the whole tree) */
  private evidence(j: Job, end: EndFile | undefined): boolean {
    return this.enforced(j) && !!end && !end.outside?.length && (!!end.enforced?.traced || !!end.unenforced);
  }

  /** an enforced job's lines as its end allows: all of them when it ran enforced (or its suite declares why it
   * cannot) and read nothing outside its inputs; each item failed when it read outside; none when nothing says how
   * it ran (its agent killed outright, its host lost before its end): those items run again */
  private vet(j: Job, end: EndFile | undefined): void {
    if (!this.enforced(j)) return;
    const seen = this.reload(j.id);
    const f = join(this.o.state, 'lines', `${j.id}.jsonl`);
    if (end?.outside?.length) {
      const why = `read outside its inputs: ${end.outside.slice(0, 10).join(', ')}${end.outside.length > 10 ? `, … (${end.outside.length})` : ''}`;
      for (const it of j.items) {
        const old = seen.get(it);
        const n = old ? Number(old['passed'] ?? 0) + Number(old['failed'] ?? 0) : 0;
        seen.set(it, { ...(old ?? { schema: ITEM_SCHEMA, item: it, key: 'suite', ms: 0 }), outcome: 'fail', ...(n ? { passed: 0, failed: n } : {}), error: why });
      }
      this.log(`${j.id} ${j.suite} on ${j.host}: ${why}`);
    } else if (!end?.enforced?.traced && !end?.unenforced) {
      if (seen.size) this.log(`${j.id} ${j.suite} on ${j.host}: ${seen.size} item lines dropped (no enforced end: ${end ? 'its end does not say it was enforced' : 'it has no end'}); they run again`);
      seen.clear();
    } else return;
    writeFileSync(f, [...seen.values()].map(r => `${JSON.stringify(r)}\n`).join(''));
  }

  private endJob(j: Job, e: { kind: JobEnd['kind']; ms?: number; error?: string; firstError?: string }, end?: EndFile): void {
    const host = j.host ? this.hosts.get(j.host) : undefined;
    const ids = this.cpusOf.get(j.id);
    if (host && ids) host.cores.release(ids);
    this.cpusOf.delete(j.id);
    this.killAsked.delete(j.id);
    this.vet(j, end);
    const results: Record<string, ItemEnd> = {};
    const seen = this.lines.get(j.id);
    for (const it of j.items) {
      const rec = seen?.get(it);
      const out = rec ? OUTCOME[String(rec['outcome'])] : undefined;
      if (out) results[it] = out;
    }
    this.sched.jobEnded(j.id, { kind: e.kind, results, ...(e.ms !== undefined ? { ms: e.ms } : {}), ...(e.error ? { error: e.error } : {}), ...(e.firstError ? { firstError: e.firstError } : {}), ...(this.evidence(j, end) ? {} : { evidence: false }) }, Date.now());
    if (j.neighbours?.end && host?.load) j.neighbours.end.load = host.load.load;
    this.db?.end(j, { kind: e.kind, ...(e.error ? { error: e.error } : {}), ...(end ? { exit: end.exit, signal: end.signal, timedOut: end.timedOut, ms: end.ms, ...(end.usage ? { usage: end.usage } : {}) } : {}) }, this.coresHeld.get(j.id));
    // what it used joins its family's measurement (CTK-040 design §3.3): jobs of 30 s and more
    if (end?.usage && j.host && j.startedAt !== undefined && (j.endedAt ?? Date.now()) - j.startedAt >= 30_000)
      this.measured.add(j.family, j.variant, j.host, j.endedAt ?? Date.now(), p90Threads(end.usage.samples), end.usage.peakRssKb || null, j.workersMost ?? j.cores);
    this.emit('job', { id: j.id, what: 'ended', kind: e.kind });
  }

  /** a job's lines from its file (after a restart) */
  private reload(id: string): Map<string, Record<string, unknown>> {
    const have = this.lines.get(id);
    if (have) return have;
    const m = new Map<string, Record<string, unknown>>();
    const f = join(this.o.state, 'lines', `${id}.jsonl`);
    if (existsSync(f))
      for (const l of readFileSync(f, 'utf8').split('\n'))
        try {
          const r = JSON.parse(l) as Record<string, unknown>;
          if (typeof r['item'] === 'string' && !m.has(r['item'])) m.set(r['item'], r);
        } catch {
          // a torn last line
        }
    this.lines.set(id, m);
    return m;
  }

  pump(): void {
    if (this.closed) return;
    const now = Date.now();
    for (const a of this.sched.schedule(now)) {
      if (a.type === 'start') this.start(a.job, a.host);
      else if (a.type === 'resize') {
        // an elastic job's grant changed (CTK-041): the executor rewrites its allowance file, job.ts follows it
        const j = this.sched.jobs.get(a.job)!;
        this.hosts.get(a.host)?.link?.send({ op: 'resize', id: this.hostId(j), workers: a.workers });
        this.log(`resize ${a.job} on ${a.host}: ${a.workers} workers`);
        this.emit('job', { id: a.job, what: 'resized', workers: a.workers });
      } else {
        this.killAsked.add(a.job);
        const j = this.sched.jobs.get(a.job)!;
        this.hosts.get(a.host)?.link?.send({ op: 'kill', id: this.hostId(j) });
        this.log(`stop ${a.job} on ${a.host}: ${a.reason}`);
      }
    }
    if (this.timer) clearTimeout(this.timer);
    const wake = this.sched.nextWake(Date.now());
    if (wake !== null) this.timer = setTimeout(() => this.pump(), Math.max(1, wake - Date.now()));
    this.saveSoon();
  }

  // ---------------------------------------------------------------- requests

  /** list the items of the request's suites that are still one coarse item, find out which hosts have the data it
   * needs, then submit it */
  async submit(spec: RequestSpec): Promise<{ id: string; notes: string[] }> {
    const notes: string[] = [];
    // the suites to list, as the client's configuration resolved them (the lister never reads the tree's .gate.d/)
    const want = new Map<string, { suite: NonNullable<Demand['run']>['suite']; tool: string }>();
    for (const d of spec.demands) if (d.itemize && d.suite && d.run?.suite && !want.has(d.suite)) want.set(d.suite, { suite: d.run.suite, tool: d.run.tool });
    if (want.size) {
      const lister = this.o.lister ?? this.o.hosts[0]!.spec.name;
      const t = Date.now();
      try {
        const tool = [...want.values()][0]!.tool;
        const r = (await this.ask(lister, { op: 'list', tree: spec.tree, tool, suites: [...want.values()].map(w => w.suite) })) as { items: Record<string, string[] | null>; errors: Record<string, string> };
        spec = {
          ...spec,
          demands: spec.demands.map(d => {
            let items = d.itemize && d.suite ? r.items[d.suite] : null;
            if (!items?.length) return d;
            const total = d.fixedMs + d.perItemMs * d.items.length;
            const { itemize: _, preemptibleListed: __, ...rest } = d;
            // a suite run one item per process starts its longest items first, as measured (CTK-JS-010): its job then
            // ends about when its slowest item does
            if (d.batch === 1 && this.db) items = longestFirst(items, this.db.itemTimes(d.family, d.variant, d.arch, Date.now() - 14 * 86_400_000));
            return { ...rest, items, perItemMs: (total - d.fixedMs) / items.length, ...(d.preemptibleListed && items.length > 1 ? { preemptible: true } : {}) };
          }),
        };
        for (const [s, e] of Object.entries(r.errors ?? {})) notes.push(`${s}: not listed, it runs whole (${e})`);
        notes.push(`listed ${Object.values(r.items ?? {}).filter(Boolean).length} of ${want.size} suites' items on ${lister} in ${((Date.now() - t) / 1000).toFixed(1)} s`);
      } catch (e) {
        notes.push(`items not listed, the suites run whole: ${(e as Error).message}`);
      }
    }
    // which data the hosts have (positive answers stay known): a suite's `data` must be on a host already; its fetches
    // are no need, since its job runs them on whichever host runs it (CTK-033 B1), but a note says when one makes data
    // that no host has yet
    const needs = [...new Set(spec.demands.flatMap(d => d.needs ?? []).filter(n => n.startsWith('data:')))];
    const fetches = new Map<string, { what: string; dir: string; suites: Set<string> }>();
    for (const d of spec.demands)
      for (const f of d.run?.fetch ?? []) {
        // its data's directory: the fetch's `dir`, or its name (the spec fetch's data is wasm-spectest-wazero-1.9.0)
        const e = fetches.get(f.name) ?? { what: f.what, dir: f.dir ?? f.name, suites: new Set<string>() };
        e.suites.add(d.suite ?? d.family);
        fetches.set(f.name, e);
      }
    const fetched = new Set<string>();
    let asked = false;
    await Promise.all(
      [...this.hosts.entries()].map(async ([name, h]) => {
        const st = this.sched.hosts.get(name)!;
        const unknown = needs.filter(n => !st.spec.data?.includes(n));
        if ((!unknown.length && !fetches.size) || !h.link) return;
        try {
          const r = await this.ask(name, { op: 'has', paths: [...new Set([...unknown.map(n => n.slice(5)), ...[...fetches.values()].map(f => f.dir)])] }, 30_000);
          const present = r['present'] as string[];
          const data = present.map(p => `data:${p}`).filter(n => unknown.includes(n));
          if (data.length) st.spec = { ...st.spec, data: [...(st.spec.data ?? []), ...data] };
          for (const p of present) fetched.add(p);
          asked = true;
        } catch (e) {
          notes.push(`${name}: its data could not be checked (${(e as Error).message})`);
        }
      }),
    );
    if (asked)
      for (const [name, f] of fetches)
        if (!fetched.has(f.dir)) notes.push(`${[...f.suites].join(', ')}: fetch ${name} (${f.what}) runs before its jobs, on each host that runs one: no host has its data yet`);
    const id = this.sched.submit(spec, Date.now());
    notes.push(...this.supersession(id));
    this.emit('request', { id, what: 'submitted' });
    this.log(`${id}: ${spec.requester} ${spec.event} ${spec.task} on ${spec.tree}${spec.source ? ` (${sourceLine(spec.source)})` : ''}${spec.config ? ` (config ${spec.config.hash}: ${spec.config.files.map(f => `${f.name}${f.local ? ' (local)' : ''}`).join(', ')})` : ''}${spec.serverCode ? `, gate code ${spec.serverCode.slice(0, 12)}` : ''}${notes.length ? `; ${notes.join('; ')}` : ''}`);
    this.pump();
    return { id, notes };
  }

  /** what a submission did to the requester's other requests (CTK-033 C2): the ones it superseded (same requester, task
   * and event), and the ones of the same event under other tasks that stay active beside it: the same requester's, or
   * (B5) the same worktree's under another requester name */
  private supersession(id: string): string[] {
    const r = this.sched.requests.get(id)!;
    const s = r.spec;
    const notes = (r.supersedes ?? []).map(o => `supersedes ${o} (${s.requester}, ${s.task}, ${s.event}): its queued jobs are cancelled and its running jobs stopped, unless this request shares them (--no-supersede keeps it)`);
    const mine = (o: RequestSpec): boolean => o.requester === s.requester || (!!s.source && o.source?.worktree === s.source.worktree);
    const others = [...this.sched.requests.values()].filter(o => o.id !== id && o.state === 'active' && mine(o.spec) && o.spec.event === s.event && (o.spec.task !== s.task || o.spec.requester !== s.requester || s.supersede === false));
    if (others.length) {
      const left = others.reduce((n, o) => n + this.sched.view(o.id).items.pending, 0);
      notes.push(`${s.requester} has ${others.length} other active ${s.event}${others.length === 1 ? '' : 's'} (${others.map(o => `${o.id} ${o.spec.task}${o.spec.requester === s.requester ? '' : ` as ${o.spec.requester}, from this worktree`}`).join(', ')}: ${left} items to go): each runs to its own end`);
    }
    return notes;
  }

  report(id: string): Promise<RequestView> {
    const r = this.sched.requests.get(id);
    if (!r) return Promise.reject(new Error(`no request ${id}`));
    if (r.state !== 'active') return Promise.resolve(this.done.get(id) ?? this.sched.view(id));
    return new Promise(resolve => this.waiting.set(id, [...(this.waiting.get(id) ?? []), resolve]));
  }

  cancel(id: string): void {
    this.sched.cancel(id, Date.now());
    this.emit('request', { id, what: 'cancelled' });
    this.pump();
  }

  /** per demand of a request: its items' lines and its jobs' ends (what verdict.ts judges) */
  records(id: string): DemandRecords[] {
    const r = this.sched.requests.get(id);
    if (!r) throw new Error(`no request ${id}`);
    return r.demands.map(ds => {
      const jobs = new Set<string>();
      const lines: Record<string, unknown>[] = [];
      const unreported = new Map<string, number>();
      for (const [item, res] of ds.results) {
        if (!res.job || !this.sched.jobs.has(res.job)) continue;
        // evidence from an earlier job of the same work: the job that proved it
        jobs.add(res.job);
        if (res.unreported) unreported.set(res.job, (unreported.get(res.job) ?? 0) + 1);
        const rec = this.reload(res.job).get(item);
        if (rec) lines.push(rec);
      }
      return {
        family: ds.spec.family,
        variant: ds.spec.variant,
        arch: ds.spec.arch,
        ...(ds.spec.suite ? { suite: ds.spec.suite } : {}),
        ...(ds.spec.run?.suite ? { submitted: ds.spec.run.suite } : {}),
        strength: ds.spec.strength,
        items: ds.spec.items.length,
        ...(ds.deferred.length ? { deferred: ds.deferred.length } : {}),
        lines,
        jobs: [...jobs].map(j => {
          const job = this.sched.jobs.get(j);
          return { id: j, ...(job?.host ? { host: job.host } : {}), dir: `gated/jobs/${this.serverId}-${j}`, ...this.endOf(j), ...(job?.neighbours ? { neighbours: job.neighbours } : {}), ...(unreported.has(j) ? { unreported: unreported.get(j)! } : {}) };
        }),
      };
    });
  }

  /** a request's failing items, by job, with the end of each job's log (`gate log`, CTK-033 C1). Only jobs whose outcomes
   * the request has (its own, those it shared, those whose evidence it took): another request's job is refused.
   * `suite` (and `arch`) names one demand, which then shows every one of its jobs, the passing ones after those with
   * failures; `job` names one job, shown whether or not it passed; `item`, one item; `tail`, how many lines of each log
   * (default 40). Unnamed, only the jobs with failing items */
  async logOf(id: string, o: { suite?: string; arch?: string; item?: string; job?: string; tail?: number } = {}): Promise<LogPart[]> {
    const r = this.sched.requests.get(id);
    if (!r) throw new Error(`no request ${id}`);
    const mine = new Set<string>();
    for (const ds of r.demands) for (const res of ds.results.values()) if (res.job) mine.add(res.job);
    if (o.job && !mine.has(o.job)) throw new Error(`${o.job} is not a job of ${id}: log shows the jobs whose outcomes ${id} has (${[...mine].join(', ') || 'none yet'})`);
    const named = (ds: (typeof r.demands)[number]) => (!o.suite || ds.spec.suite === o.suite || ds.spec.family === o.suite) && (!o.arch || ds.spec.arch === o.arch);
    if ((o.suite || o.arch) && !r.demands.some(named)) throw new Error(`${id} has no demand ${o.suite ?? ''}${o.arch ? `@${o.arch}` : ''} (${r.demands.map(ds => `${ds.spec.suite ?? ds.spec.family}@${ds.spec.arch}`).join(', ')})`);
    const parts: LogPart[] = [];
    for (const ds of r.demands) {
      if (!named(ds)) continue;
      const byJob = new Map<string, LogPart['items']>();
      for (const [item, res] of ds.results) {
        if (o.item ? item !== o.item : res.outcome === 'pass') continue;
        if (o.job && res.job !== o.job) continue;
        const rec = res.job ? this.reload(res.job).get(item) : undefined;
        const error = typeof rec?.['error'] === 'string' ? rec['error'] : res.note;
        byJob.set(res.job ?? '', [...(byJob.get(res.job ?? '') ?? []), { item, outcome: res.outcome, ...(error ? { error } : {}) }]);
      }
      if (o.item) for (const item of ds.awaiting.keys()) if (item === o.item) byJob.set('', [...(byJob.get('') ?? []), { item, outcome: 'pending' }]);
      // a demand or a job asked for by name: all its jobs, those that passed too, to read what they printed (after the
      // jobs with failures, which the loop above added); an item asked for shows only the jobs that ran it
      if ((o.suite || o.job) && !o.item) for (const res of ds.results.values()) if (res.job && (!o.job || res.job === o.job) && !byJob.has(res.job)) byJob.set(res.job, []);
      for (const [job, items] of byJob) {
        const j = job ? this.sched.jobs.get(job) : undefined;
        const part: LogPart = { suite: ds.spec.suite ?? ds.spec.family, arch: ds.spec.arch, strength: ds.spec.strength, job: job || null, host: j?.host ?? null, dir: j ? `gated/jobs/${this.hostId(j)}` : null, items, log: null };
        if (!j?.host) part.why = job ? `${job} never started` : 'no job ran them';
        else
          try {
            const a = await this.ask(j.host, { op: 'tail', id: this.hostId(j), lines: o.tail ?? 40 }, 30_000);
            part.log = (a['lines'] as string[] | null) ?? null;
            if (a['why']) part.why = String(a['why']);
          } catch (e) {
            part.why = `its log could not be read: ${(e as Error).message}`;
          }
        parts.push(part);
      }
    }
    return parts;
  }

  private endOf(id: string): Partial<EndFile> & { host?: string } {
    const have = this.ends.get(id);
    if (have) return have;
    const f = join(this.o.state, 'lines', `${id}.end.json`);
    return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as EndFile & { host: string }) : {};
  }

  /** the versions each architecture's jobs run with, for the planner's fingerprints: an architecture whose hosts are not
   * all connected, or disagree, is left out (its fingerprints end in `?` and stay keyed by tree) */
  toolchains(): Partial<Record<Arch, ToolVersions>> {
    const out: Partial<Record<Arch, ToolVersions>> = {};
    const byArch = new Map<Arch, (ToolVersions | undefined)[]>();
    for (const h of this.hosts.values()) byArch.set(h.cfg.spec.arch, [...(byArch.get(h.cfg.spec.arch) ?? []), h.link ? h.toolchain : undefined]);
    for (const [arch, tcs] of byArch) {
      const keys = new Set(tcs.map(t => (t ? JSON.stringify(Object.entries(t).sort()) : '')));
      if (keys.size === 1 && tcs[0]) out[arch] = tcs[0];
    }
    return out;
  }

  /** each host: its cores, what it may use now and why, its load, its jobs */
  hostsView(): unknown[] {
    const now = Date.now();
    return [...this.sched.hosts.values()].map(st => {
      const h = this.hosts.get(st.spec.name);
      return {
        name: st.spec.name,
        arch: st.spec.arch,
        cores: st.spec.cores,
        capacity: this.sched.capacity(st.spec.name),
        ...(st.limitWhy || this.sched.held(st.spec.name) ? { why: [st.limitWhy, this.sched.held(st.spec.name) ? `timing holds ${this.sched.held(st.spec.name)}: slots ${[...this.sched.slotsInUse(st.spec.name).keys()].join(', ')}` : ''].filter(Boolean).join('; ') } : {}),
        state: st.state,
        executor: h?.link ? 'connected' : 'not connected',
        ...(h?.load ? { load: h.load.load, nproc: h.load.nproc, sampled: `${Math.round((now - h.load.at) / 1000)} s ago` } : {}),
        ...(st.spec.quietCores !== undefined ? { quietCores: st.spec.quietCores } : {}),
        // admission by measured use (CTK-040): what the running jobs are charged, and the signals that guard it
        charged: Math.round(st.running.reduce((n, id) => n + (this.sched.jobs.get(id)!.charge ?? this.sched.jobs.get(id)!.width ?? 0), 0) * 100) / 100,
        ...(st.signals?.cpuWait !== null && st.signals?.cpuWait !== undefined ? { pressure: st.signals.cpuWait } : {}),
        ...(st.signals?.cpuSome !== null && st.signals?.cpuSome !== undefined ? { psi: st.signals.cpuSome } : {}),
        ...(st.signals?.memAvailKb !== undefined ? { memAvailKb: st.signals.memAvailKb } : {}),
        ...(st.signals?.memTotalKb !== undefined ? { memTotalKb: st.signals.memTotalKb } : {}),
        ...(st.paused ? { paused: true } : {}),
        ...(st.measuring ? { measuring: true } : {}),
        running: st.running.map(id => {
          const j = this.sched.jobs.get(id)!;
          const who = [...new Set(j.dependents.map(d => this.sched.requests.get(d.request)?.spec.requester ?? '?'))];
          const w = j.width ?? j.cores;
          return `${j.id} ${j.family}${j.variant ? ` ${j.variant}` : ''} @${j.arch}, ${j.items.length} items, ${j.slot !== undefined ? `timing slot ${j.slot}, ` : ''}${w} cores${j.upTo ? `, ${j.cores}–${j.upTo} workers, ${j.workers ?? j.cores} now${j.batch ? ` (batches of ${j.batch})` : ''}` : ''}${j.charge !== undefined && j.charge !== w ? ` (charged ${j.charge}${j.upTo ? '' : ', as measured'})` : ''}, ${Math.round((now - j.startedAt!) / 1000)} s, for ${who.join(', ')}`;
        }),
      };
    });
  }

  // ---------------------------------------------------------------- the dashboard (dash.ts)

  /** a change the dashboard may show: its HTTP side pushes what changed to the pages watching */
  emit(kind: string, payload: unknown): void {
    for (const fn of this.watchers)
      try {
        fn(kind, payload);
      } catch (e) {
        this.log(`dashboard: ${(e as Error).message}`);
      }
  }

  watch(fn: (kind: string, payload: unknown) => void): () => void {
    this.watchers.add(fn);
    return () => this.watchers.delete(fn);
  }

  hostFacts(name: string): HostFacts {
    const h = this.hosts.get(name);
    if (!h) return {};
    return {
      executor: h.link ? 'connected' : 'not connected',
      ...(h.load ? { load: h.load.load, nproc: h.load.nproc, sampledAt: h.load.at } : {}),
      cpus: h.cfg.cpus,
      ...(h.cfg.shared ? { shared: true } : {}),
      others: h.others,
    };
  }

  jobFacts(id: string): JobFacts {
    const cores = this.coresHeld.get(id);
    const seen = this.lines.get(id);
    let failed = 0;
    if (seen) for (const r of seen.values()) if (r['outcome'] !== 'pass' && r['outcome'] !== 'skip') failed++;
    return { ...(cores ? { cores } : {}), ...(seen ? { done: seen.size, failed } : {}) };
  }

  /** item lines a minute over the last five whole minutes and this one */
  itemsPerMinute(): number {
    const now = Date.now() / 60_000;
    const m = Math.floor(now);
    let n = 0;
    for (const [k, c] of this.perMinute) if (k < m - 5) this.perMinute.delete(k);
    else n += c;
    return n / (5 + (now - m));
  }

  // ---------------------------------------------------------------- state

  private saveSoon(): void {
    if (this.saveTimer || this.closed) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.save();
    }, 1_000);
  }

  /** the scheduler's snapshot, written whole and renamed into place */
  save(): void {
    const f = join(this.o.state, 'scheduler.json');
    writeFileSync(`${f}.tmp`, JSON.stringify({ serverId: this.serverId, savedAt: new Date().toISOString(), scheduler: this.sched.snapshot(), cores: Object.fromEntries(this.coresHeld) }));
    renameSync(`${f}.tmp`, f);
    this.db?.sync(this.sched, id => this.coresHeld.get(id), Date.now());
  }

  /** requests and jobs that ended two days ago, and their lines; evidence older than the policy allows (seven days),
   * and the jobs and lines that only it kept */
  prune(): void {
    const n = this.sched.prune(Date.now(), 2 * 86_400_000);
    if (n.requests || n.jobs || n.evidence) this.log(`pruned ${n.requests} requests, ${n.jobs} jobs, ${n.evidence} items of expired evidence`);
    for (const f of readdirSync(join(this.o.state, 'lines'))) {
      const id = f.replace(/\.(jsonl|end\.json)$/, '');
      if (!this.sched.jobs.has(id)) {
        rmSync(join(this.o.state, 'lines', f), { force: true });

        this.lines.delete(id);
        this.ends.delete(id);
      }
    }
    for (const id of this.coresHeld.keys()) if (!this.sched.jobs.has(id)) this.coresHeld.delete(id);
    this.save();
  }

  async close(): Promise<void> {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.save();
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    clearInterval(this.pruneTimer);
    for (const h of this.hosts.values()) {
      clearTimeout(h.lostTimer);
      h.link?.close();
    }
    this.db?.close();
  }
}
