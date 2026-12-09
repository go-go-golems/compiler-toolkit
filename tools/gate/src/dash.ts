// dash.ts — gated's dashboard (CTK-030): a read-only view of the scheduler over HTTP, served on the loopback interface
// of the server's host and reached through ssh (`npm run gate -- dashboard`). The page (dash/index.html, page.js,
// model.js) is static; this file serves it and its data:
//
//   GET /                         the page
//   GET /page.js, /model.js       its script (model.js: the pure part, which test/dash.test.ts imports)
//   GET /api/state?window=1h&at=T one snapshot: the server, the hosts, the jobs and requests of the window ending at T
//                                 (default now), the scheduler's last notes, the counters of the bar
//   GET /api/requests/ID?at=T     one request in depth: its demands, explain lines, the items that did not pass and
//                                 those pending (capped), its configuration stamp
//   GET /api/events?window=1h     Server-Sent Events: `state` on connect and every 30 s; `job`, `request`, `host`, each
//                                 an entity in the state's shape, whenever one changed (at most once a second)
//
// Nothing here writes: GET (and HEAD) only, no cancel, no submit. Every string of a request reaches the page as data
// and is put there as text. The server listens on a loopback address only, and answers only requests whose Host is a
// loopback name (a page of another site that rebinds its name to 127.0.0.1 gets nothing).
//
// The state of a time T before now is the retained history sliced at T (`slice`): a job is queued, running or ended at
// T by its times; an item's outcome is known at T once the job that gave it ended. What is not kept per time (why a job
// waited, a running job's progress) is the last thing the scheduler recorded, or estimated from the job's times, and
// marked so. The simulator's replay (sim/replay.ts) is the same slicing of a finished scenario at a moving time.

import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, Server as HttpServer, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Suite } from '../types.ts';
import type { DemandRecords } from './remote.ts';
import type { Scheduler } from './scheduler.ts';
import { judgeDemand, judgeRequest } from './verdict.ts';
import type { EventClass, Job, LedgerLine, RequestView } from './types.ts';

// ---------------------------------------------------------------- what the dashboard reads

/** a host as only its driver knows it (remote.ts) */
export interface HostFacts {
  executor?: string;
  /** the executor's last load sample */
  load?: number[];
  nproc?: number;
  sampledAt?: number;
  /** each core's CPU list */
  cpus?: string[];
  /** other projects share it (bling) */
  shared?: boolean;
  /** the cores other work used, sampled (at most one sample a half minute, two days) */
  others?: { at: number; cores: number }[];
}

/** a job as only its driver knows it */
export interface JobFacts {
  /** the indexes of the host's cores it holds (or held) */
  cores?: number[];
  /** items with a line so far, and those of them that did not pass */
  done?: number;
  failed?: number;
}

export interface DashMeta {
  /** what the bar says: `gated · uu` */
  name: string;
  mode: 'live' | 'here' | 'replay';
  pid?: number;
  /** the configuration the server was deployed with */
  config?: string;
  /** a replay: what it plays */
  scenario?: string;
}

/** a scheduler and what its driver adds: Remote, Local, or a replay */
export interface DashSource {
  sched: Scheduler;
  /** the source's clock (a replay's moves faster than the wall clock, by `rate`) */
  now?(): number;
  /** the virtual milliseconds per wall millisecond (default 1; 0 when a replay has ended) */
  rate?(): number;
  /** when the process (or a replay's clock) started: shown, never the history's limit (that is the oldest time the
   * scheduler retained) */
  startedAt?: number;
  /** false: every state is a slice, never the scheduler's live fields (a replay) */
  live?: boolean;
  hostFacts?(name: string): HostFacts;
  jobFacts?(id: string): JobFacts;
  /** item lines a minute, over the last few minutes */
  itemsPerMinute?(): number;
  records?(id: string): DemandRecords[];
  /** changes as they happen: the dashboard pushes what changed */
  watch?(fn: (kind: string, payload: unknown) => void): () => void;
}

// ---------------------------------------------------------------- the state

export interface DashJob {
  id: string;
  family: string;
  variant: string;
  arch: string;
  suite?: string;
  host?: string;
  /** the host's cores it holds, by index (absent: the page places it) */
  cores?: number[];
  /** how many cores it holds (or will) */
  width: number;
  /** what it counts against its host's cores, when its family was measured to use other than its width (CTK-040) */
  charge?: number;
  /** elastic (CTK-041): the workers it has now, and the most it may be granted */
  workers?: number;
  upTo?: number;
  state: Job['state'];
  queuedAt: number;
  startedAt?: number;
  endedAt?: number;
  items: number;
  done: number;
  /** items that did not pass, in a suite that does not allow failures */
  failed: number;
  /** items that did not pass, in a suite that allows them (`failuresAllowed`) */
  known: number;
  /** the event of the most urgent request it works for */
  event?: EventClass;
  /** `done` is estimated from its times (a slice of the past) */
  estimated?: boolean;
  /** why it waits (the scheduler's last word on it) */
  blockKind?: Job['blockKind'];
  blocked?: string;
  /** a slice of the past: the reason is the last one recorded before it started, not necessarily the one at T */
  reasonOfLast?: boolean;
  rank?: number;
  preemptible: boolean;
  memoryHeavy: boolean;
  /** it holds the timing resource: a timed run */
  timed: boolean;
  stopReason?: Job['stopReason'];
  preemptions?: number;
  attempt: number;
  /** how it ended: done, failed (an item did not pass), stopped (preempted, timeout, unneeded), cancelled */
  outcome?: 'done' | 'failed' | 'stopped' | 'cancelled';
  /** the requests waiting for it, and who asked */
  requests: string[];
  requesters: string[];
  /** made for another request's demand */
  createdFor: string;
}

export interface LedgerCounts {
  total: number;
  passed: number;
  /** failures in suites that allow them (`failuresAllowed`): the verdict judges them by count */
  known: number;
  failed: number;
  pending: number;
  deferred: number;
}

export interface DashRequest {
  id: string;
  requester: string;
  task: string;
  event: string;
  tree: string;
  state: RequestView['state'];
  /** the scheduler's verdict: per item (a known failure is a failure) */
  verdict: RequestView['verdict'];
  /** an ended request judged by its suites' expectations (verdict.ts), as `wait` prints it: known failures pass by
   * their counts. Absent where the source has no records (a replay) */
  judged?: 'pass' | 'fail';
  submittedAt: number;
  firstStartAt: number | null;
  finishedAt: number | null;
  items: RequestView['items'];
  ledger: LedgerCounts;
  savedMs: number;
  demands: number;
  config?: { hash: string; files: number; local: string[] };
  audit?: { checked: number; disagreed: number };
}

export interface DashHost {
  name: string;
  arch: string;
  cores: number;
  capacity: number;
  why?: string;
  state: string;
  executor?: string;
  load?: number[];
  nproc?: number;
  sampledAt?: number;
  quietCores?: number;
  timing: boolean;
  shared: boolean;
  cpus?: string[];
  others?: { at: number; cores: number }[];
}

export interface DashState {
  schema: 'ctk-gate-dash/1';
  /** the source's time, and how fast it moves */
  now: number;
  rate: number;
  /** the time this state is of (now, or a time in the past) and the window before it */
  at: number;
  window: number;
  live: boolean;
  /** the oldest time the history goes back to */
  since: number;
  server: DashMeta & { startedAt?: number; policy: string; stats: Scheduler['stats'] };
  bar: { running: number; queued: number; requests: number; itemsPerMinute: number; failing: number };
  hosts: DashHost[];
  jobs: DashJob[];
  requests: DashRequest[];
  notes: { at: number; kind: string; text: string }[];
  /** every requester the server remembers, in the order they first asked: the page gives each a hue by this order */
  requesters: string[];
}

export const WINDOWS: Record<string, number> = { '15m': 15 * 60_000, '1h': 3_600_000, '6h': 6 * 3_600_000, '24h': 24 * 3_600_000 };
const KEEP_MS = 2 * 86_400_000;

const nowOf = (src: DashSource): number => (src.now ? src.now() : Date.now());

/** the suites the demands carry (a request's `run.suite`): what says whose failures are allowed */
function suiteOf(sched: Scheduler, rid: string, d: number): Suite | undefined {
  return sched.requests.get(rid)?.demands[d]?.spec.run?.suite;
}

/** per job: the items whose outcome it gave, and those of them that did not pass (from the requests' results) */
function outcomesByJob(sched: Scheduler, from: number): Map<string, { done: Set<string>; failed: Set<string> }> {
  const by = new Map<string, { done: Set<string>; failed: Set<string> }>();
  for (const r of sched.requests.values()) {
    if (r.finishedAt !== null && r.finishedAt < from) continue;
    for (const ds of r.demands)
      for (const [item, res] of ds.results) {
        if (!res.job || res.via === 'cache') continue;
        const e = by.get(res.job) ?? { done: new Set<string>(), failed: new Set<string>() };
        by.set(res.job, e);
        e.done.add(item);
        if (res.outcome !== 'pass') e.failed.add(item);
      }
  }
  return by;
}

/** a job as of time t: its state then, or null when it did not exist yet */
function stateAt(j: Job, t: number, live: boolean): Job['state'] | null {
  if (live) return j.state;
  if (j.queuedAt > t) return null;
  if (j.startedAt !== undefined && j.startedAt <= t && (j.endedAt === undefined || j.endedAt > t)) return 'running';
  if (j.endedAt !== undefined && j.endedAt <= t) return j.state === 'stopping' || j.state === 'running' ? 'done' : j.state;
  return 'queued';
}

function jobOf(src: DashSource, j: Job, t: number, live: boolean, outs: ReturnType<typeof outcomesByJob>, now: number): DashJob | null {
  const sched = src.sched;
  const state = stateAt(j, t, live);
  if (!state) return null;
  const facts = src.jobFacts?.(j.id) ?? {};
  const out = outs.get(j.id);
  let done = out?.done.size ?? 0;
  let failed = out?.failed.size ?? 0;
  let estimated = false;
  const ended = state === 'done' || state === 'cancelled';
  if (state === 'running' || state === 'stopping') {
    if (live && facts.done !== undefined) {
      done = facts.done;
      failed = facts.failed ?? 0;
    } else if (!live) {
      // a slice of the past: by its times
      const end = j.endedAt ?? now;
      done = end > j.startedAt! ? Math.floor((j.items.length * (t - j.startedAt!)) / (end - j.startedAt!)) : 0;
      failed = 0;
      estimated = true;
    } else done = failed = 0;
  } else if (state === 'queued') done = failed = 0;
  else if (facts.done !== undefined && !out) {
    done = facts.done;
    failed = facts.failed ?? 0;
  }
  const requesters = [...new Set(j.dependents.map(d => sched.requests.get(d.request)?.spec.requester).filter((x): x is string => !!x))];
  if (!requesters.length) {
    const who = sched.requests.get(j.createdFor)?.spec.requester;
    if (who) requesters.push(who);
  }
  const started = state !== 'queued' && j.startedAt !== undefined;
  // a suite whose failures are allowed: they are known failures, judged by count
  const allowed = !!j.run?.suite?.failuresAllowed;
  // the event it works for: the most urgent of the requests waiting for it (its colour on the page)
  const rank = sched.policy.rank;
  const events = [...new Set([j.createdFor, ...j.dependents.map(d => d.request)])].map(id => sched.requests.get(id)?.spec.event).filter((e): e is EventClass => !!e);
  const event = events.sort((a, b) => rank[a] - rank[b])[0];
  return {
    id: j.id,
    family: j.family,
    variant: j.variant,
    arch: j.arch,
    ...(j.suite ? { suite: j.suite } : {}),
    ...(started && j.host ? { host: j.host } : {}),
    ...(started && facts.cores ? { cores: facts.cores } : {}),
    width: Math.max(1, j.width ?? j.cores),
    ...(j.charge !== undefined && j.charge !== (j.width ?? j.cores) ? { charge: j.charge } : {}),
    ...(j.upTo ? { workers: j.workers ?? j.cores, upTo: j.upTo } : {}),
    state,
    queuedAt: j.queuedAt,
    ...(started ? { startedAt: j.startedAt } : {}),
    ...(ended && j.endedAt !== undefined ? { endedAt: j.endedAt } : {}),
    items: j.items.length,
    done,
    failed: allowed ? 0 : failed,
    known: allowed ? failed : 0,
    ...(event ? { event } : {}),
    ...(estimated ? { estimated } : {}),
    // why it waits: now, the scheduler's last pass; in the past, the last reason it recorded before it started
    ...(state === 'queued' && (live ? j.blockKind : j.lastBlock) ? { blockKind: live ? j.blockKind : j.lastBlock!.kind, blocked: live ? j.blocked : j.lastBlock!.why } : {}),
    ...(state === 'queued' && !live ? { reasonOfLast: true } : {}),
    ...(state === 'queued' ? { rank: sched.rankOf(j, t) } : {}),
    preemptible: j.preemptible,
    memoryHeavy: !!j.memoryHeavy,
    timed: j.needs.includes('timing'),
    ...(j.stopReason && (ended || state === 'stopping') ? { stopReason: j.stopReason } : {}),
    ...(j.preemptions ? { preemptions: j.preemptions } : {}),
    attempt: j.attempt,
    ...(ended ? { outcome: state === 'cancelled' ? 'cancelled' : j.stopReason ? 'stopped' : failed && !allowed ? 'failed' : 'done' } : {}),
    requests: [...new Set(j.dependents.map(d => d.request))],
    requesters,
    createdFor: j.createdFor,
  } as DashJob;
}

/** a request's items by what became of them, as of t (live: now); `only`: one demand of it */
function countsAt(src: DashSource, id: string, t: number, live: boolean, only?: number): LedgerCounts {
  const sched = src.sched;
  const r = sched.requests.get(id)!;
  const c: LedgerCounts = { total: 0, passed: 0, known: 0, failed: 0, pending: 0, deferred: 0 };
  const ended = r.finishedAt !== null && r.finishedAt <= t;
  r.demands.forEach((ds, i) => {
    if (only !== undefined && i !== only) return;
    const allowed = !!suiteOf(sched, id, i)?.failuresAllowed;
    const deferred = new Set(ds.deferred);
    for (const item of ds.spec.items) {
      c.total++;
      const res = ds.results.get(item);
      let known = !!res;
      if (res && !live && !ended) {
        const j = res.job ? sched.jobs.get(res.job) : undefined;
        known = res.via === 'cache' ? true : j?.endedAt !== undefined ? j.endedAt <= t : false;
      }
      if (!known) {
        if (deferred.has(item) && (live || ended)) c.deferred++;
        else c.pending++;
      } else if (res!.outcome === 'pass') c.passed++;
      else if (allowed) c.known++;
      else c.failed++;
    }
  });
  return c;
}

const judgedCache = new WeakMap<Scheduler, Map<string, 'pass' | 'fail'>>();

/** an ended request by its suites (the demands carry them as the client's configuration resolved them), as `gate wait`
 * judges it */
function judgedOf(src: DashSource, id: string): 'pass' | 'fail' | undefined {
  if (!src.records) return undefined;
  const cache = judgedCache.get(src.sched) ?? new Map<string, 'pass' | 'fail'>();
  judgedCache.set(src.sched, cache);
  const have = cache.get(id);
  if (have) return have;
  const r = src.sched.requests.get(id)!;
  const suites = r.demands.map(ds => ds.spec.run?.suite).filter((x): x is Suite => !!x);
  try {
    const recs = src.records(id);
    // the request-level judgement `gate wait` prints (verdict.ts): a diagnostic demand never fails a request
    const ok = r.state === 'done' && judgeRequest(recs, suites).ok;
    cache.set(id, ok ? 'pass' : 'fail');
    return ok ? 'pass' : 'fail';
  } catch {
    return undefined;
  }
}

function requestOf(src: DashSource, id: string, t: number, live: boolean): DashRequest | null {
  const r = src.sched.requests.get(id)!;
  if (r.submittedAt > t) return null;
  const v = src.sched.view(id);
  const ended = r.finishedAt !== null && (live || r.finishedAt <= t);
  const ledger = countsAt(src, id, t, live);
  const cfg = r.spec.config;
  return {
    id,
    requester: v.requester,
    task: v.task,
    event: v.event,
    tree: v.tree,
    state: ended ? v.state : 'active',
    verdict: ended ? v.verdict : null,
    ...(ended ? ((j: 'pass' | 'fail' | undefined) => (j ? { judged: j } : {}))(judgedOf(src, id)) : {}),
    submittedAt: v.submittedAt,
    firstStartAt: v.firstStartAt !== null && (live || v.firstStartAt <= t) ? v.firstStartAt : null,
    finishedAt: ended ? v.finishedAt : null,
    items: live || ended ? v.items : { ...v.items, pending: ledger.pending },
    ledger,
    savedMs: v.savedMs,
    demands: r.demands.length,
    ...(cfg ? { config: { hash: cfg.hash, files: cfg.files.length, local: cfg.files.filter(f => f.local).map(f => f.name) } } : {}),
    ...(v.audit ? { audit: { checked: v.audit.checked, disagreed: v.audit.disagreed.length } } : {}),
  };
}

function hostOf(src: DashSource, name: string, from: number, t: number, live: boolean): DashHost {
  const sched = src.sched;
  const st = sched.hosts.get(name)!;
  const f = src.hostFacts?.(name) ?? {};
  const others = f.others?.filter(s => s.at >= from - 60_000 && s.at <= t);
  return {
    name,
    arch: st.spec.arch,
    cores: st.spec.cores,
    capacity: sched.capacity(name),
    ...(live && st.limitWhy ? { why: st.limitWhy } : {}),
    state: st.state,
    ...(f.executor ? { executor: f.executor } : {}),
    ...(f.load ? { load: f.load, nproc: f.nproc } : {}),
    ...(f.sampledAt ? { sampledAt: f.sampledAt } : {}),
    ...(st.spec.quietCores !== undefined ? { quietCores: st.spec.quietCores } : {}),
    timing: !!st.spec.exclusive?.['timing'],
    shared: !!f.shared,
    ...(f.cpus ? { cpus: f.cpus } : {}),
    ...(others ? { others } : {}),
  };
}

function policyLine(sched: Scheduler): string {
  const p = sched.policy;
  return `evidence by ${p.keyBy}${p.audit.share ? `, audit ${Math.round(p.audit.share * 100)}% at ${p.audit.events.join(', ')}` : ''}, ${p.order}${p.backfill ? ', backfilling' : ''}${p.preempt.enabled ? ', preemption' : ''}`;
}

/** the dashboard's snapshot: the window of `windowMs` ending at `at` (default: now) */
export function dashState(src: DashSource, meta: DashMeta, o: { windowMs?: number; at?: number } = {}): DashState {
  const sched = src.sched;
  const now = nowOf(src);
  const windowMs = Math.min(o.windowMs ?? WINDOWS['1h']!, KEEP_MS);
  // the history is what the scheduler retained (restored across a restart), not the process's uptime
  const since = oldest(sched, now);
  const t = Math.min(now, Math.max(o.at ?? now, since));
  const live = src.live !== false && t >= now - 1_000;
  const from = t - windowMs;
  const outs = outcomesByJob(sched, from);
  const jobs: DashJob[] = [];
  for (const j of sched.jobs.values()) {
    // in the window: queued, running or ended within it
    if (j.queuedAt > t) continue;
    if (j.endedAt !== undefined && j.endedAt < from) continue;
    const dj = jobOf(src, j, t, live, outs, now);
    if (!dj) continue;
    // a job cancelled before it started is of no interest once it is gone
    if (dj.state === 'cancelled' && dj.startedAt === undefined && (dj.endedAt ?? t) < t - 60_000) continue;
    jobs.push(dj);
  }
  const requests: DashRequest[] = [];
  for (const r of sched.requests.values()) {
    if (r.submittedAt > t) continue;
    if (r.finishedAt !== null && r.finishedAt < from) continue;
    const dr = requestOf(src, r.id, t, live);
    if (dr) requests.push(dr);
  }
  requests.sort((a, b) => (a.state === 'active' ? 0 : 1) - (b.state === 'active' ? 0 : 1) || b.submittedAt - a.submittedAt);
  const hosts = [...sched.hosts.keys()].map(n => hostOf(src, n, from, t, live));
  const active = requests.filter(r => r.state === 'active');
  const ipm = live && src.itemsPerMinute ? src.itemsPerMinute() : itemsPerMinute(jobs, t);
  return {
    schema: 'ctk-gate-dash/1',
    now,
    rate: src.rate ? src.rate() : 1,
    at: t,
    window: windowMs,
    live,
    since,
    server: { ...meta, ...(src.startedAt !== undefined ? { startedAt: src.startedAt } : {}), policy: policyLine(sched), stats: { ...sched.stats } },
    bar: {
      running: jobs.filter(j => j.state === 'running' || j.state === 'stopping').length,
      queued: jobs.filter(j => j.state === 'queued').length,
      requests: active.length,
      itemsPerMinute: Math.round(ipm),
      failing: active.reduce((n, r) => n + r.ledger.failed, 0),
    },
    hosts,
    jobs,
    requests,
    notes: sched.log.filter(l => l.at <= t && l.at >= from).slice(-40),
    requesters: requesterOrder(sched),
  };
}

/** requesters by their first request the scheduler still has (stable while the history is) */
function requesterOrder(sched: Scheduler): string[] {
  const first = new Map<string, number>();
  for (const r of sched.requests.values()) {
    const w = r.spec.requester;
    if (!first.has(w) || first.get(w)! > r.submittedAt) first.set(w, r.submittedAt);
  }
  return [...first].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1)).map(([w]) => w);
}

/** the items that ended over the last ten minutes of the window, a minute */
function itemsPerMinute(jobs: DashJob[], t: number): number {
  let n = 0;
  for (const j of jobs) if (j.endedAt !== undefined && j.endedAt > t - 600_000) n += j.done;
  return n / 10;
}

/** the oldest time the scheduler still knows something of */
function oldest(sched: Scheduler, now: number): number {
  let o = now;
  for (const r of sched.requests.values()) o = Math.min(o, r.submittedAt);
  for (const j of sched.jobs.values()) o = Math.min(o, j.queuedAt);
  return Math.max(o, now - KEEP_MS);
}

// ---------------------------------------------------------------- one request in depth

export interface DemandRow {
  family: string;
  variant: string;
  arch: string;
  suite?: string;
  strength: string;
  failuresAllowed?: string;
  counts: LedgerCounts;
  /** pass/fail by the suite's expectations once every item has an outcome (verdict.ts), else null */
  verdict: 'pass' | 'fail' | null;
  messages: string[];
  jobs: string[];
}

export interface RequestDetail {
  request: DashRequest;
  demands: DemandRow[];
  /** why it is not done (live only) */
  explain: string[];
  /** the items that did not pass, and those still pending (each capped) */
  failed: LedgerLine[];
  pending: LedgerLine[];
  more: { failed: number; pending: number };
  config?: { hash: string; files: { name: string; local: boolean; sha256: string }[] };
  failures: RequestView['failures'];
}

const CAP = 200;

export function requestDetail(src: DashSource, id: string, o: { at?: number } = {}): RequestDetail | null {
  const sched = src.sched;
  const r = sched.requests.get(id);
  if (!r) return null;
  const now = nowOf(src);
  const t = Math.min(now, o.at ?? now);
  const live = src.live !== false && t >= now - 1_000;
  const request = requestOf(src, id, t, live);
  if (!request) return null;
  let records: DemandRecords[] | null = null;
  if (src.records && live)
    try {
      records = src.records(id);
    } catch {
      records = null;
    }
  const ledger = sched.ledger(id);
  const demands: DemandRow[] = r.demands.map((ds, i) => {
    const suite = ds.spec.run?.suite;
    const counts = countsAt(src, id, t, live, i);
    let verdict: DemandRow['verdict'] = null;
    let messages: string[] = [];
    if (!counts.pending) {
      const rec = records?.[i];
      if (rec && suite)
        try {
          const v = judgeDemand(rec, [suite]);
          verdict = v.ok ? 'pass' : 'fail';
          messages = v.verdicts.filter(x => !x.ok).map(x => x.message);
        } catch (e) {
          verdict = counts.failed ? 'fail' : 'pass';
          messages = [`not judged by its suite: ${(e as Error).message}`];
        }
      else verdict = counts.failed ? 'fail' : 'pass';
    }
    const jobs = new Set<string>([...ds.awaiting.values()]);
    for (const res of ds.results.values()) if (res.job && res.via !== 'cache') jobs.add(res.job);
    return {
      family: ds.spec.family,
      variant: ds.spec.variant,
      arch: ds.spec.arch,
      ...(ds.spec.suite ? { suite: ds.spec.suite } : {}),
      strength: ds.spec.strength,
      ...(suite?.failuresAllowed ? { failuresAllowed: suite.failuresAllowed } : {}),
      counts,
      verdict,
      messages,
      jobs: [...jobs],
    };
  });
  // an item without an outcome: `pending`, or `not-run` once its request ended without it (superseded, cancelled: the
  // ledger says so since CTK-035); neither is a failure here, and both list as not done
  const noOutcome = (l: LedgerLine) => !l.via && (l.outcome === 'pending' || l.outcome === 'not-run');
  const isFailed = (l: LedgerLine) => l.outcome !== 'pass' && l.outcome !== 'deferred' && !noOutcome(l);
  const failed = ledger.filter(isFailed);
  const pending = ledger.filter(noOutcome);
  return {
    request,
    demands,
    // explain is of the present; of the past, only an ended request's end is known
    explain: live ? sched.explain(id, now) : r.finishedAt !== null && r.finishedAt <= t ? sched.explain(id, t) : ['(why it waits is known for the present only; this is the history)'],
    failed: failed.slice(0, CAP),
    pending: pending.slice(0, CAP),
    more: { failed: Math.max(0, failed.length - CAP), pending: Math.max(0, pending.length - CAP) },
    ...(r.spec.config ? { config: r.spec.config } : {}),
    failures: sched.view(id).failures.slice(0, 50),
  };
}

// ---------------------------------------------------------------- the HTTP side

const PAGE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'dash');
const FILES: Record<string, { file: string; type: string }> = {
  '/': { file: 'index.html', type: 'text/html; charset=utf-8' },
  '/index.html': { file: 'index.html', type: 'text/html; charset=utf-8' },
  '/page.js': { file: 'page.js', type: 'text/javascript; charset=utf-8' },
  '/model.js': { file: 'model.js', type: 'text/javascript; charset=utf-8' },
};
const HEADERS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};
const LOOPBACK = /^(127\.\d+\.\d+\.\d+|localhost|\[::1\])(:\d+)?$/;

export interface Dashboard {
  url: string;
  port: number;
  close(): Promise<void>;
}

/** serve the dashboard of `src` on a loopback address; `port` 0 takes a free one */
export async function serveDashboard(src: DashSource, meta: DashMeta, o: { host?: string; port: number; log?: (l: string) => void }): Promise<Dashboard> {
  const host = o.host ?? '127.0.0.1';
  if (!/^(127\.\d+\.\d+\.\d+|::1|localhost)$/.test(host)) throw new Error(`the dashboard listens on a loopback address only (ssh is its access control), not ${host}`);
  // the page's files, read on each request (they are small): a page edited on disk is served at its next load
  const page = (path: string): { body: Buffer; type: string } | undefined => {
    const f = FILES[path];
    return f ? { body: readFileSync(join(PAGE_DIR, f.file)), type: f.type } : undefined;
  };
  for (const f of Object.values(FILES)) readFileSync(join(PAGE_DIR, f.file)); // missing files: an error now, not later
  const clients = new Set<{ res: ServerResponse; windowMs: number }>();
  const last = new Map<string, string>();

  /** the entities that may change: hosts, jobs not ended (or ended a minute ago), active requests (or just ended) */
  const flush = (): void => {
    if (!clients.size) return;
    // what may have changed since the last flush: two minutes, or more on a replay's faster clock
    const s = dashState(src, meta, { windowMs: Math.max(120_000, (src.rate ? src.rate() : 1) * 10_000) });
    const out: string[] = [];
    const seen = new Set<string>();
    const diff = (kind: string, id: string, v: unknown): void => {
      const k = `${kind}:${id}`;
      const j = JSON.stringify(v);
      seen.add(k);
      if (last.get(k) === j) return;
      last.set(k, j);
      out.push(`event: ${kind}\ndata: ${j}\n\n`);
    };
    for (const h of s.hosts) diff('host', h.name, h);
    for (const j of s.jobs) diff('job', j.id, j);
    for (const r of s.requests) diff('request', r.id, r);
    for (const k of [...last.keys()]) if (!seen.has(k)) last.delete(k);
    out.push(`event: tick\ndata: ${JSON.stringify({ now: s.now, rate: s.rate, bar: s.bar, stats: s.server.stats, notes: s.notes.slice(-10) })}\n\n`);
    for (const c of clients) send(c, out.join(''));
  };
  const send = (c: { res: ServerResponse }, text: string): void => {
    // a reader that does not keep up is dropped: it reconnects and takes a snapshot
    if (c.res.writableLength > 2_000_000) return void c.res.destroy();
    c.res.write(text);
  };
  let pending: NodeJS.Timeout | null = null;
  let lastFlush = 0;
  const soon = (): void => {
    if (pending) return;
    pending = setTimeout(() => {
      pending = null;
      lastFlush = Date.now();
      try {
        flush();
      } catch (e) {
        o.log?.(`dashboard: ${(e as Error).message}`);
      }
    }, Math.max(200, 1_000 - (Date.now() - lastFlush)));
    pending.unref();
  };
  const unwatch = src.watch?.(() => soon()) ?? (() => {});
  // what changes without an event (reasons to wait, capacity, a replay's clock): every few seconds
  const tick = setInterval(soon, src.live === false ? 1_000 : 5_000);
  tick.unref();
  const heal = setInterval(() => {
    for (const c of clients) send(c, `event: state\ndata: ${JSON.stringify(dashState(src, meta, { windowMs: c.windowMs }))}\n\n`);
  }, 30_000);
  heal.unref();

  const server: HttpServer = createServer((req: IncomingMessage, res: ServerResponse) => {
    try {
      handle(req, res);
    } catch (e) {
      if (!res.headersSent) json(res, 500, { error: (e as Error).message });
      else res.destroy();
    }
  });
  const handle = (req: IncomingMessage, res: ServerResponse): void => {
    if (!LOOPBACK.test(req.headers.host ?? '')) return json(res, 421, { error: 'the dashboard answers requests for a loopback address only' });
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { ...HEADERS, allow: 'GET, HEAD', 'content-type': 'application/json' });
      return void res.end(JSON.stringify({ error: 'the dashboard is read-only' }));
    }
    const url = new URL(req.url ?? '/', 'http://localhost');
    const f = Object.hasOwn(FILES, url.pathname) ? page(url.pathname) : undefined;
    if (f) {
      res.writeHead(200, { ...HEADERS, 'content-type': f.type, 'content-length': f.body.length });
      return void res.end(req.method === 'HEAD' ? undefined : f.body);
    }
    const windowMs = WINDOWS[url.searchParams.get('window') ?? ''] ?? WINDOWS['1h']!;
    const atParam = url.searchParams.get('at');
    const at = atParam !== null && /^-?\d+$/.test(atParam) ? Number(atParam) : undefined;
    if (url.pathname === '/api/state') return json(res, 200, dashState(src, meta, { windowMs, ...(at !== undefined ? { at } : {}) }));
    const m = /^\/api\/requests\/([\w-]{1,40})$/.exec(url.pathname);
    if (m) {
      const d = requestDetail(src, m[1]!, at !== undefined ? { at } : {});
      return d ? json(res, 200, d) : json(res, 404, { error: `no request ${m[1]}` });
    }
    if (url.pathname === '/api/events') {
      res.writeHead(200, { ...HEADERS, 'content-type': 'text/event-stream', connection: 'keep-alive' });
      const c = { res, windowMs };
      clients.add(c);
      res.write(`retry: 3000\nevent: state\ndata: ${JSON.stringify(dashState(src, meta, { windowMs }))}\n\n`);
      const ping = setInterval(() => res.write(': ping\n\n'), 15_000);
      ping.unref();
      req.on('close', () => {
        clearInterval(ping);
        clients.delete(c);
      });
      return;
    }
    json(res, 404, { error: `no ${url.pathname}` });
  };
  await new Promise<void>((ok, fail) => server.once('error', fail).listen(o.port, host, () => ok()));
  const port = (server.address() as AddressInfo).port;
  const url = `http://${host.includes(':') ? `[${host}]` : host}:${port}/`;
  o.log?.(`dashboard: ${url}`);
  return {
    url,
    port,
    close: async () => {
      unwatch();
      clearInterval(tick);
      clearInterval(heal);
      if (pending) clearTimeout(pending);
      for (const c of clients) c.res.end();
      server.closeAllConnections();
      await new Promise<void>(r => server.close(() => r()));
    },
  };
}

function json(res: ServerResponse, code: number, body: unknown): void {
  const b = Buffer.from(JSON.stringify(body));
  res.writeHead(code, { ...HEADERS, 'content-type': 'application/json; charset=utf-8', 'content-length': b.length });
  res.end(b);
}

/** `--http HOST:PORT` */
export function parseListen(s: string): { host: string; port: number } {
  const m = /^(?:\[?([\w.:]+?)\]?:)?(\d{1,5})$/.exec(s);
  if (!m) throw new Error(`--http takes HOST:PORT or PORT, not ${s}`);
  return { host: m[1] ?? '127.0.0.1', port: Number(m[2]) };
}
