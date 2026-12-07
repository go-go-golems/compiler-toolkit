// schedule.ts — packing jobs into a host's budget of cores (README.md, "How a run works"). Each job declares the
// cores it keeps busy and its expected minutes. Jobs are taken longest first. The first waiting job starts as soon as
// it fits; a later one may start before it only when that cannot delay it (EASY backfilling): it ends, by its
// estimate, before the first job's reserved start, or it fits beside the first job then. A job wider than the whole
// budget runs alone. The same rule drives the real runs (runPacked) and the estimates (simulate), so a test of one is
// a test of the other.

export interface Packable {
  jobs: number;
  minutes: number;
}

/** a running job: its width and its expected end (minutes on the run's clock) */
export interface Running {
  w: number;
  end: number;
}

/** the order jobs are considered in: the longest first, the widest first among equals (stable otherwise) */
export function order<T extends Packable>(jobs: readonly T[]): T[] {
  return jobs
    .map((j, i) => ({ j, i }))
    .sort((a, b) => b.j.minutes - a.j.minutes || b.j.jobs - a.j.jobs || a.i - b.i)
    .map(x => x.j);
}

/** a job's width in a budget */
export const width = (j: Packable, budget: number): number => Math.max(1, Math.min(budget, j.jobs));

/** the index in `queue` (in order) of the job to start now with `free` cores, or -1 to wait for one to end */
export function pick(queue: readonly Packable[], free: number, budget: number, running: readonly Running[], now: number): number {
  if (!queue.length) return -1;
  const need = width(queue[0]!, budget);
  if (need <= free) return 0;
  // the first job's reservation: the time enough running jobs will have ended, and what is left beside it then
  let f = free;
  let shadow = Infinity;
  let extra = 0;
  for (const r of [...running].sort((a, b) => a.end - b.end)) {
    f += r.w;
    if (f >= need) {
      shadow = Math.max(now, r.end);
      extra = f - need;
      break;
    }
  }
  for (let i = 1; i < queue.length; i++) {
    const w = width(queue[i]!, budget);
    if (w <= free && (now + queue[i]!.minutes <= shadow || w <= extra)) return i;
  }
  return -1;
}

/** run every job, at most `budget` cores' worth at once; results in the order of `jobs` */
export async function runPacked<T extends Packable, R>(jobs: readonly T[], budget: number, start: (job: T) => Promise<R>): Promise<R[]> {
  const queue = order(jobs);
  const results = new Map<T, R>();
  const running = new Set<Running>();
  const t0 = Date.now();
  const now = () => (Date.now() - t0) / 60000;
  let free = budget;
  await new Promise<void>((resolve, reject) => {
    const next = () => {
      if (!queue.length && !running.size) return resolve();
      for (let i = pick(queue, free, budget, [...running], now()); i >= 0; i = pick(queue, free, budget, [...running], now())) {
        const job = queue.splice(i, 1)[0]!;
        const r: Running = { w: width(job, budget), end: now() + job.minutes };
        free -= r.w;
        running.add(r);
        start(job).then(res => {
          results.set(job, res);
          free += r.w;
          running.delete(r);
          next();
        }, reject);
      }
    };
    next();
  });
  return jobs.map(j => results.get(j)!);
}

/** when each job would start and end if it took exactly its minutes */
export function simulate<T extends Packable>(jobs: readonly T[], budget: number): { job: T; start: number; end: number }[] {
  const queue = order(jobs);
  const out: { job: T; start: number; end: number }[] = [];
  const running: Running[] = [];
  let free = budget;
  let now = 0;
  while (queue.length || running.length) {
    for (let i = pick(queue, free, budget, running, now); i >= 0; i = pick(queue, free, budget, running, now)) {
      const job = queue.splice(i, 1)[0]!;
      const w = width(job, budget);
      free -= w;
      running.push({ end: now + job.minutes, w });
      out.push({ job, start: now, end: now + job.minutes });
    }
    running.sort((a, b) => a.end - b.end);
    const done = running.shift();
    if (!done) break;
    now = done.end;
    free += done.w;
  }
  return out;
}
