// helpers.ts — a hand-cranked driver for the scheduler: the test says what time it is and how each job ends.

import { Scheduler } from '../src/scheduler.ts';
import type { Demand, HostSpec, ItemEnd, Job, JobEnd, Policy, RequestSpec, RequestView } from '../src/types.ts';

export const UU: HostSpec = { name: 'uu', arch: 'x64', cores: 12, data: ['data:corpora'], exclusive: { board: 1 } };
export const BLING: HostSpec = { name: 'bling', arch: 'arm64', cores: 4 };

export class Driver {
  now = 0;
  sched: Scheduler;
  started: Job[] = [];
  killed: string[] = [];
  /** elastic jobs' grants as the scheduler changed them (CTK-041) */
  resized: { job: string; workers: number }[] = [];
  reports: RequestView[] = [];

  constructor(hosts: HostSpec[] = [UU, BLING], policy: Partial<Policy> = {}) {
    this.sched = new Scheduler(hosts, policy);
    this.sched.onReport = v => this.reports.push(v);
  }

  submit(spec: Partial<RequestSpec> & { demands: Demand[] }): string {
    const id = this.sched.submit({ requester: 'ada', task: 't', event: 'checkpoint', tree: 'T', ...spec }, this.now);
    this.tick();
    return id;
  }

  /** let dt milliseconds pass, then one scheduling pass; returns the jobs it started */
  tick(dt = 0): Job[] {
    this.now += dt;
    const before = this.started.length;
    for (const a of this.sched.schedule(this.now)) {
      if (a.type === 'start') this.started.push(a.job);
      else if (a.type === 'kill') this.killed.push(a.job);
      else this.resized.push({ job: a.job, workers: a.workers });
    }
    return this.started.slice(before);
  }

  /** a job ends; `results`: an outcome for every item by default, or the ones given */
  end(job: Job | string, results?: Record<string, ItemEnd> | ((item: string) => ItemEnd), kind: JobEnd['kind'] = 'done', error?: string): void {
    const j = typeof job === 'string' ? this.sched.jobs.get(job)! : job;
    const r = typeof results === 'function' ? Object.fromEntries(j.items.map(it => [it, results(it)])) : (results ?? Object.fromEntries(j.items.map(it => [it, 'pass' as const])));
    this.sched.jobEnded(j.id, { kind, results: r, ...(error ? { error } : {}) }, this.now);
    this.tick();
  }

  running(): Job[] {
    return [...this.sched.jobs.values()].filter(j => j.state === 'running');
  }

  queued(): Job[] {
    return [...this.sched.jobs.values()].filter(j => j.state === 'queued');
  }

  view(id: string): RequestView {
    return this.sched.view(id);
  }
}

export const items = (n: number, from = 1, prefix = 'i'): string[] => Array.from({ length: n }, (_, k) => `${prefix}${from + k}`);

/** a demand: 10 s fixed and 1 s per item on 2 cores, unless said otherwise */
export function demand(family: string, its: string[] | number, over: Partial<Demand> = {}): Demand {
  return { family, variant: '', arch: 'x64', items: typeof its === 'number' ? items(its) : its, inputs: 'in1', strength: 'required', cores: 2, fixedMs: 10_000, perItemMs: 1_000, timeoutMs: 600_000, ...over };
}

/** wait for a condition, not for a time (CTK-035): a loaded machine takes longer, never differently. Fails after `ms`
 * naming what it waited for and, from `state`, what it saw */
export async function until(what: string, ok: () => boolean, state: () => string = () => '', ms = 60_000): Promise<void> {
  for (const t0 = Date.now(); !ok(); await new Promise(r => setTimeout(r, 20))) if (Date.now() - t0 > ms) throw new Error(`waited ${ms / 1000} s for ${what}${state() ? `; ${state()}` : ''}`);
}
