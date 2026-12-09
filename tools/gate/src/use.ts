// use.ts — what each family was measured to use, per host: the scheduler's predictions (CTK-040 design §3.3).
//
// A figure is one job's 90th-percentile threads over 10-second windows (usage.ts p90Threads) and its peak resident
// memory. The model keeps each family's last `window` figures per host and predicts the largest of them: the bursts of
// the recent past, conservative against a single quiet run. It is filled from the job database at the server's start
// (fromDb) and from each job's end afterwards (add); the scheduler only reads it.
//
// Figures are kept per worker (CTK-041 design §4.2): a job's threads and memory divided by the workers it had (its
// largest grant, or its cores), so an elastic job is predicted at any grant; a fixed job's prediction is unchanged.

import { DatabaseSync } from 'node:sqlite';

export interface Use {
  /** busy hardware threads at the job's bursts */
  threads?: number;
  /** peak resident memory, KiB (an upper bound: shared pages count per process) */
  memKb?: number;
  /** how many jobs the figures come from */
  n: number;
  /** the workers the figures are for (the model's: 1, per worker); absent: the job's cores */
  workers?: number;
}

interface Figure {
  at: number;
  threads: number | null;
  memKb: number | null;
}

const key = (family: string, variant: string, host: string): string => `${family}\u0000${variant}\u0000${host}`;

export class UseModel {
  readonly window: number;
  private figures = new Map<string, Figure[]>();
  constructor(window = 5) {
    this.window = window;
  }

  /** one ended job's figures; a job without any (too short, or unsampled) adds nothing */
  add(family: string, variant: string, host: string, at: number, threads: number | null | undefined, memKb: number | null | undefined, workers = 1): void {
    if ((threads ?? null) === null && (memKb ?? null) === null) return;
    const k = key(family, variant, host);
    const list = this.figures.get(k) ?? [];
    const w = Math.max(1, workers);
    list.push({ at, threads: threads == null ? null : threads / w, memKb: memKb == null ? null : Math.round(memKb / w) });
    list.sort((a, b) => a.at - b.at);
    while (list.length > this.window) list.shift();
    this.figures.set(k, list);
  }

  get(family: string, variant: string, host: string): Use | undefined {
    const list = this.figures.get(key(family, variant, host));
    if (!list?.length) return undefined;
    const t = list.map(f => f.threads).filter((x): x is number => x !== null);
    const m = list.map(f => f.memKb).filter((x): x is number => x !== null);
    return { ...(t.length ? { threads: Math.max(...t) } : {}), ...(m.length ? { memKb: Math.max(...m) } : {}), n: list.length, workers: 1 };
  }

  get size(): number {
    return this.figures.size;
  }

  /** the model from a job database: every server's ended jobs, the last `window` of each family on each host */
  static fromDb(path: string, window = 5): UseModel {
    const model = new UseModel(window);
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      const rows = db
        .prepare(
          `SELECT family, variant, host, ended_at, cpu_p90, peak_rss_kb, workers FROM (
             SELECT family, COALESCE(variant, '') AS variant, host, ended_at, cpu_p90, peak_rss_kb, COALESCE(workers, cores, 1) AS workers,
               ROW_NUMBER() OVER (PARTITION BY family, COALESCE(variant, ''), host ORDER BY ended_at DESC) AS k
             FROM jobs WHERE host IS NOT NULL AND ended_at IS NOT NULL AND (cpu_p90 IS NOT NULL OR peak_rss_kb IS NOT NULL)
               AND ended_at - started_at >= 30000)
           WHERE k <= ?`,
        )
        .all(window) as { family: string; variant: string; host: string; ended_at: number; cpu_p90: number | null; peak_rss_kb: number | null; workers: number }[];
      for (const r of rows) model.add(r.family, r.variant, r.host, r.ended_at, r.cpu_p90, r.peak_rss_kb, r.workers);
    } finally {
      db.close();
    }
    return model;
  }
}
