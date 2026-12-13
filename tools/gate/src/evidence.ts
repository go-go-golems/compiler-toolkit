// Assemble the observations credited to a demand, independent of transport and storage.
import type { Suite } from '../types.ts';
import type { Usage } from './db.ts';
import type { DemandState } from './scheduler.ts';
import { judgeDemand } from './verdict.ts';
import type { Job, Progress } from './types.ts';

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

export function demandRecords(
  ds: DemandState, jobsById: ReadonlyMap<string, Job>, dirOf: (job: string) => string,
  line: (job: string, item: string) => Record<string, unknown> | undefined,
  endOf: (job: string) => Partial<EndFile> & { host?: string },
): DemandRecords {
  const jobs = new Set<string>();
  const lines: Record<string, unknown>[] = [];
  const unreported = new Map<string, number>();
  for (const [item, res] of ds.results) {
    if (!res.job || !jobsById.has(res.job)) continue;
    // evidence from an earlier job of the same work: the job that proved it
    jobs.add(res.job);
    if (res.unreported) unreported.set(res.job, (unreported.get(res.job) ?? 0) + 1);
    const rec = line(res.job, item);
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
      const job = jobsById.get(j);
      return { id: j, ...(job?.host ? { host: job.host } : {}), dir: dirOf(j), ...endOf(j), ...(job?.neighbours ? { neighbours: job.neighbours } : {}), ...(unreported.has(j) ? { unreported: unreported.get(j)! } : {}) };
    }),
  };
}

/** Only a settled demand can be judged. Keep the first reason while that demand is alive. */
const failures = new WeakMap<DemandState, string | null>();

export function progressOf(
  demands: DemandState[], jobs: ReadonlyMap<string, Job>,
  reported: (job: string, item: string) => boolean,
  records: (ds: DemandState) => DemandRecords,
): Progress {
  const running = new Set<string>();
  const queued = new Set<string>();
  const observed = new Set<string>();
  const findings: Progress['findings'] = [];
  const allowed: string[] = [];
  for (const [demand, ds] of demands.entries()) {
    const s = ds.spec;
    if (s.run?.suite?.failuresAllowed) allowed.push(`${s.family}|${s.variant}|${s.arch}`);
    for (const [item, job] of ds.awaiting) {
      const state = jobs.get(job)?.state;
      if (state === 'queued') queued.add(job);
      if (state !== 'running') continue;
      running.add(job);
      if (reported(job, item)) observed.add(`${job}:${item}`);
    }
    if (ds.awaiting.size || s.strength === 'diagnostic' || (s.suite && !s.run?.suite)) continue;
    let reason = failures.get(ds);
    if (reason === undefined) {
      const judged = judgeDemand(records(ds), []);
      reason = judged.verdicts.find(v => !v.ok)?.message.split('\n')[0] ?? null;
      failures.set(ds, reason);
    }
    if (reason) findings.push({ demand, suite: s.suite ?? s.family, arch: s.arch, reason });
  }
  return { running: running.size, queued: queued.size, observed: observed.size, findings, allowed };
}
