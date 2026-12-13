// local.ts — the scheduler with a real clock and real processes on this machine.
//
// A job is an argv array (never a shell string) started in a process group of its own. The process learns what to
// run and where to report from its environment:
//
//   GATED_ITEMS     a file with the job's items, one per line
//   GATED_RESULTS   a file to append one JSON line per finished item to: {"item":"…","outcome":"pass"|"fail"}
//   GATED_JOB, GATED_FAMILY, GATED_VARIANT, GATED_TREE
//
// Results are read from the file, never from the output: a job that is stopped keeps the items it had finished, and
// one that exits without a line for an item has not proven it.

import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { Scheduler } from './scheduler.ts';
import { SERVING } from './policy.ts';
import type { HostSpec, Job, JobEnd, Outcome, Policy, RequestSpec, RequestView } from './types.ts';

export interface Command {
  argv: string[];
  cwd?: string;
  env?: Record<string, string>;
}

export interface LocalOptions {
  /** how a job is run */
  command: (job: Job) => Command;
  /** the host this machine is, as the scheduler sees it (default: `local`, every core, both data and devices none) */
  host?: HostSpec;
  /** default SERVING (policy.ts): evidence keyed by tree (this one-machine backend does not run jobs enforced, so it
   * may not reuse across trees as the deployment's REUSE does) */
  policy?: Partial<Policy>;
  /** the jobs' item and result files (default: a temporary directory, removed by close()) */
  dir?: string;
  /** from SIGTERM to SIGKILL */
  graceMs?: number;
}

export class Local {
  sched: Scheduler;
  private opts: LocalOptions;
  private dir: string;
  private ownDir: boolean;
  private procs = new Map<string, { child: ChildProcess; results: string; stopped: boolean; started: number }>();
  private waiting = new Map<string, ((v: RequestView) => void)[]>();
  private done = new Map<string, RequestView>();
  private timer: NodeJS.Timeout | null = null;
  private closed = false;

  constructor(opts: LocalOptions) {
    this.opts = opts;
    this.ownDir = !opts.dir;
    this.dir = opts.dir ?? mkdtempSync(join(tmpdir(), 'gated-'));
    mkdirSync(this.dir, { recursive: true });
    const host = opts.host ?? { name: 'local', arch: process.arch === 'arm64' ? 'arm64' : 'x64', cores: availableParallelism() };
    this.sched = new Scheduler([host], opts.policy ?? SERVING, Date.now());
    this.sched.onReport = v => {
      if (v.interim) return;
      this.done.set(v.id, v);
      for (const fn of this.waiting.get(v.id) ?? []) fn(v);
      this.waiting.delete(v.id);
    };
  }

  /** submit a request; the promise resolves with its final report */
  submit(spec: RequestSpec): { id: string; report: Promise<RequestView> } {
    const id = this.sched.submit(spec, Date.now());
    const report = this.report(id);
    this.pump();
    return { id, report };
  }

  /** a request's final report, whenever it comes; anyone may wait for it, any number of times */
  status(id: string): RequestView {
    return this.sched.view(id);
  }

  report(id: string): Promise<RequestView> {
    const r = this.sched.requests.get(id);
    if (!r) return Promise.reject(new Error(`no request ${id}`));
    if (r.state !== 'active') return Promise.resolve(this.done.get(id) ?? this.sched.view(id));
    return new Promise<RequestView>(resolve => this.waiting.set(id, [...(this.waiting.get(id) ?? []), resolve]));
  }

  cancel(id: string): void {
    this.sched.cancel(id, Date.now());
    this.pump();
  }

  /** stop every job and the clock */
  async close(): Promise<void> {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    const ends = [...this.procs.values()].map(p => new Promise<void>(r => p.child.once('close', () => r())));
    for (const [id] of this.procs) this.kill(id);
    await Promise.all(ends);
    if (this.ownDir) rmSync(this.dir, { recursive: true, force: true });
  }

  private pump(): void {
    if (this.closed) return;
    const now = Date.now();
    for (const a of this.sched.schedule(now)) {
      if (a.type === 'start') this.start(a.job);
      else if (a.type === 'kill') this.kill(a.job);
      // a resize: this runner runs a job's command whole, without batches (CTK-041 is the executor's)
    }
    if (this.timer) clearTimeout(this.timer);
    const wake = this.sched.nextWake(Date.now());
    if (wake !== null) this.timer = setTimeout(() => this.pump(), Math.max(1, wake - Date.now()));
  }

  private start(job: Job): void {
    const items = join(this.dir, `${job.id}.items`);
    const results = join(this.dir, `${job.id}.results`);
    writeFileSync(items, `${job.items.join('\n')}\n`);
    writeFileSync(results, '');
    const cmd = this.opts.command(job);
    const child = spawn(cmd.argv[0]!, cmd.argv.slice(1), {
      cwd: cmd.cwd,
      env: { ...process.env, ...cmd.env, GATED_ITEMS: items, GATED_RESULTS: results, GATED_JOB: job.id, GATED_FAMILY: job.family, GATED_VARIANT: job.variant, GATED_TREE: job.tree },
      stdio: 'ignore',
      detached: true, // a process group of its own: stopping it stops what it started
    });
    const rec = { child, results, stopped: false, started: Date.now() };
    this.procs.set(job.id, rec);
    let failed: string | null = null;
    child.once('error', e => (failed = e.message));
    child.once('close', (code, signal) => {
      this.procs.delete(job.id);
      const end: JobEnd = failed
        ? { kind: 'infra', results: {}, error: `${cmd.argv[0]}: ${failed}` }
        : { kind: rec.stopped ? 'stopped' : 'done', results: read(results), ms: Date.now() - rec.started, ...(code ? { error: `exit ${code}` } : signal && !rec.stopped ? { error: `killed by ${signal}` } : {}) };
      this.sched.jobEnded(job.id, end, Date.now());
      this.pump();
    });
  }

  private kill(id: string): void {
    const p = this.procs.get(id);
    if (!p || p.stopped) return;
    p.stopped = true;
    const signal = (s: NodeJS.Signals): void => {
      try {
        if (p.child.pid) process.kill(-p.child.pid, s);
      } catch {
        // gone already
      }
    };
    signal('SIGTERM');
    setTimeout(() => this.procs.has(id) && signal('SIGKILL'), this.opts.graceMs ?? 2_000).unref();
  }
}

/** the outcomes in a results file: one JSON line per item; a line that is not one is ignored, as is a second line
 * for an item */
function read(file: string): Record<string, Outcome> {
  const out: Record<string, Outcome> = {};
  if (!existsSync(file)) return out;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line) as { item?: unknown; outcome?: unknown };
      if (typeof r.item === 'string' && (r.outcome === 'pass' || r.outcome === 'fail') && !(r.item in out)) out[r.item] = r.outcome;
    } catch {
      // a torn last line of a job that was stopped
    }
  }
  return out;
}
