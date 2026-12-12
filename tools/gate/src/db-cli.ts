// db-cli.ts — `npm run gate -- db …` (CTK-037): the job database (db.ts) from the command line.
//
//   npm run gate -- db "SELECT …" [--json] [--file FILE]   a read-only query: the server's database, or FILE
//   npm run gate -- db report [--since 24h|7d|ISO] [--md FILE] [--file FILE]
//                                                         the canned reports (REPORTS below), as text or Markdown
//   npm run gate -- db pull [FILE]                        a consistent copy of the server's database (default gate.db)
//   npm run gate -- db schema [--file FILE]               the tables and views
//
// `--file` reads a local database (one `db pull` fetched, or one `node tools/gate/src/db.ts import` made) without the
// server. docs/db.md describes the tables; each report below is plain SQL over them, so a report and a query agree.

import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { query } from './db.ts';

export interface Rows {
  columns: string[];
  rows: unknown[][];
  truncated: boolean;
}
export type Ask = (sql: string) => Promise<Rows>;

/** the window a report covers: `24h`, `7d`, `90m`, or an ISO time; null: everything */
export function since(arg: string | undefined, now = Date.now()): number | null {
  if (!arg) return null;
  const m = /^(\d+(?:\.\d+)?)(m|h|d)$/.exec(arg);
  if (m) return now - Number(m[1]) * { m: 60_000, h: 3_600_000, d: 86_400_000 }[m[2] as 'm' | 'h' | 'd'];
  const t = Date.parse(arg);
  if (Number.isNaN(t)) throw new Error(`--since ${arg}: not a duration (24h, 7d, 90m) or a time`);
  return t;
}

const MIN = 60000.0;

/** the canned reports: a title, what it answers, and its SQL over jobs from `from` (ms) on */
export const REPORTS: { title: string; what: string; sql: (from: number) => string }[] = [
  {
    title: 'Requests by event',
    what: 'how long each kind of request took from submission to its end, and how many jobs ran for it',
    sql: from => `
SELECT r.event, count(*) AS requests,
  round(avg(r.finished_at - r.submitted_at) / ${MIN}, 1) AS mean_min,
  round(max(r.finished_at - r.submitted_at) / ${MIN}, 1) AS max_min,
  sum(r.items_total) AS items, sum(r.items_cached) AS cached, sum(r.items_run) AS run
FROM requests r WHERE r.submitted_at >= ${from} AND r.finished_at IS NOT NULL AND r.state = 'done'
GROUP BY r.event ORDER BY sum(r.finished_at - r.submitted_at) DESC`,
  },
  {
    title: 'Where job time went, by host',
    what: 'jobs that ran: minutes waiting in the queue, minutes running, and the core-minutes they were given and used (used: only jobs whose host sampled them)',
    sql: from => `
SELECT host, count(*) AS jobs, round(sum(wait_ms) / ${MIN}) AS wait_min, round(sum(run_ms) / ${MIN}) AS run_min,
  round(sum(run_ms * given) / ${MIN}) AS given_core_min,
  sum(cpu_ms IS NOT NULL) AS sampled,
  round(sum(CASE WHEN cpu_ms IS NOT NULL THEN run_ms * given END) / ${MIN}) AS sampled_given_core_min,
  round(sum(cpu_ms) / ${MIN}) AS used_cpu_min,
  round(sum(cpu_ms) * 100.0 / sum(CASE WHEN cpu_ms IS NOT NULL THEN run_ms * given END), 1) AS use_pct
FROM job_times WHERE started_at >= ${from} AND ended_at IS NOT NULL
GROUP BY host ORDER BY run_min DESC`,
  },
  {
    title: 'Waits by reason',
    what: 'the queue time of jobs that ran, by the reason they last waited for (block history, where recorded, splits a wait between reasons)',
    sql: from => `
SELECT COALESCE(last_block_kind, '(none)') AS reason, count(*) AS jobs, round(sum(wait_ms) / ${MIN}) AS wait_min,
  round(avg(wait_ms) / ${MIN}, 1) AS mean_min, round(max(wait_ms) / ${MIN}, 1) AS max_min
FROM job_times WHERE started_at >= ${from} AND wait_ms > 0
GROUP BY reason ORDER BY wait_min DESC`,
  },
  {
    title: 'Waits by recorded reason span',
    what: 'from the block history (live recording only): minutes spent waiting for each reason, the numbers taken out of the text',
    sql: from => `
SELECT kind, substr(why, 1, 70) AS why, count(DISTINCT job) AS jobs, round(sum(to_at - from_at) / ${MIN}) AS min
FROM block_spans WHERE from_at >= ${from} AND to_at IS NOT NULL
GROUP BY kind, substr(why, 1, 70) ORDER BY min DESC LIMIT 20`,
  },
  {
    title: 'Families by cost',
    what: 'per family and host: jobs, minutes running, minutes waiting, the cores given, the cores used (sampled jobs), peak memory, and run time against the estimate',
    sql: from => `
SELECT family, host, count(*) AS jobs, round(sum(run_ms) / ${MIN}) AS run_min, round(sum(wait_ms) / ${MIN}) AS wait_min,
  round(avg(run_ms) / ${MIN}, 1) AS mean_run_min, max(given) AS given,
  round(avg(used_cores), 2) AS used_cores, round(avg(use) * 100, 0) AS use_pct,
  round(max(peak_rss_kb) / 1024.0) AS peak_mib,
  round(avg(CAST(run_ms AS REAL) / NULLIF(est_ms, 0)), 2) AS run_per_est
FROM job_times WHERE started_at >= ${from} AND ended_at IS NOT NULL
GROUP BY family, host ORDER BY sum(run_ms) DESC LIMIT 25`,
  },
  {
    title: 'The longest waits',
    what: 'jobs that waited longest before they started, what they were for, and why they last waited',
    sql: from => `
SELECT j.id, j.family, j.host, r.event, r.requester, round(j.wait_ms / ${MIN}, 1) AS wait_min, round(j.run_ms / ${MIN}, 1) AS run_min,
  j.last_block_kind AS reason, substr(j.last_block_why, 1, 60) AS why
FROM job_times j LEFT JOIN requests r ON r.server = j.server AND r.id = j.created_for
WHERE j.started_at >= ${from} ORDER BY j.wait_ms DESC LIMIT 15`,
  },
  {
    title: 'The longest requests, and what they waited for last',
    what: 'requests that took longest, with the job that ended last: was it waiting or running?',
    sql: from => `
SELECT r.id, r.event, r.requester, round((r.finished_at - r.submitted_at) / ${MIN}, 1) AS took_min,
  j.id AS last_job, j.family, round(j.wait_ms / ${MIN}, 1) AS its_wait_min, round(j.run_ms / ${MIN}, 1) AS its_run_min, j.last_block_kind AS reason
FROM requests r JOIN job_times j ON j.server = r.server AND j.id = (
  SELECT jr.job FROM job_requests jr JOIN jobs x ON x.server = jr.server AND x.id = jr.job
  WHERE jr.server = r.server AND jr.request = r.id AND x.ended_at IS NOT NULL ORDER BY x.ended_at DESC LIMIT 1)
WHERE r.submitted_at >= ${from} AND r.state = 'done' ORDER BY r.finished_at - r.submitted_at DESC LIMIT 15`,
  },
  {
    title: 'Timed runs',
    what: 'jobs that held a timing resource: how long, how they ended, and the jobs whose last wait was for them',
    sql: from => `
SELECT t.id, t.created_for AS request, t.attempt, round(t.run_ms / ${MIN}, 1) AS run_min, t.end_kind, t.exit, t.stop_reason,
  round(t.cpu_ms / ${MIN}, 1) AS cpu_min,
  (SELECT count(*) FROM jobs w WHERE w.server = t.server AND w.last_block_why LIKE '%' || t.id || ' %') AS jobs_waiting,
  (SELECT round(sum(w.started_at - w.queued_at) / ${MIN}) FROM jobs w WHERE w.server = t.server AND w.last_block_why LIKE '%' || t.id || ' %') AS their_wait_min
FROM job_times t WHERE t.needs LIKE '%"timing"%' AND t.started_at >= ${from} ORDER BY t.started_at`,
  },
  {
    title: 'Slots given against CPUs busy, by hour',
    what: "per host and hour, from the executor's 10-s samples: the share of the gate's slots the scheduler had given to jobs, and the share of the gate's hardware threads (on uu two a slot, a core and its SMT sibling) /proc/stat says were busy; the gap is reserved but idle capacity",
    sql: from => `
SELECT strftime('%m-%d %H:00', (at / 3600000) * 3600, 'unixepoch') AS hour_utc, host,
  round(avg(allotted) * 100.0 / max(slots)) AS given_pct, round(avg(busy_gate) * 100.0 / max(gate_cpus)) AS busy_pct,
  round(avg(allotted), 1) AS given_slots, round(avg(charged), 1) AS charged_slots, max(slots) AS slots, round(avg(busy_gate), 1) AS busy_threads, max(gate_cpus) AS threads,
  round(avg(busy - busy_gate), 1) AS busy_outside, round(avg(cpu_wait) * 100) AS cpu_wait_pct, round(avg(cpu_some) * 100) AS psi_pct, round(avg(load1), 1) AS load1, count(*) AS samples
FROM host_samples WHERE at >= ${from} AND busy IS NOT NULL
GROUP BY at / 3600000, host ORDER BY at / 3600000, host`,
  },
  {
    title: 'Given and used cores by hour',
    what: 'per host and hour: the cores the gate gave its jobs (average over the hour), the CPU its sampled jobs used, and the load average',
    sql: from => `
WITH RECURSIVE hours(h) AS (
  -- from the hour of the window's first job; no job in the window, no hours (not every hour since 1970)
  SELECT h FROM (SELECT (MIN(started_at) / 3600000) * 3600000 AS h FROM jobs WHERE started_at >= ${from}) WHERE h IS NOT NULL
  UNION ALL SELECT h + 3600000 FROM hours WHERE h + 3600000 <= (SELECT MAX(COALESCE(ended_at, started_at)) FROM jobs))
SELECT strftime('%m-%d %H:00', h / 1000, 'unixepoch') AS hour_utc, j.host,
  round(sum(MAX(0, MIN(j.ended_at, h + 3600000) - MAX(j.started_at, h)) * j.given) / 3600000.0, 1) AS given_cores,
  round(sum(CASE WHEN j.cpu_ms IS NOT NULL THEN MAX(0, MIN(j.ended_at, h + 3600000) - MAX(j.started_at, h)) * j.used_cores END) / 3600000.0, 1) AS used_cores,
  (SELECT round(avg(load1), 1) FROM host_samples s WHERE s.host = j.host AND s.at >= h AND s.at < h + 3600000) AS load1,
  count(*) AS jobs
FROM hours JOIN job_times j ON j.started_at < h + 3600000 AND j.ended_at > h
GROUP BY h, j.host ORDER BY h, j.host`,
  },
];

const cell = (v: unknown): string => (v === null || v === undefined ? '' : typeof v === 'number' ? String(Math.round(v * 100) / 100) : String(v));

/** rows as an aligned text table, or a Markdown one */
export function table(r: Rows, md = false): string {
  const body = r.rows.map(x => x.map(cell));
  if (md) return [`| ${r.columns.join(' | ')} |`, `|${r.columns.map(() => '---').join('|')}|`, ...body.map(x => `| ${x.join(' | ')} |`)].join('\n');
  const w = r.columns.map((c, i) => Math.max(c.length, ...body.map(x => x[i]!.length)));
  const fmt = (x: string[]) => x.map((s, i) => s.padEnd(w[i]!)).join('  ').trimEnd();
  return [fmt(r.columns), fmt(w.map(n => '-'.repeat(n))), ...body.map(fmt)].join('\n');
}

/** every report over the window */
export async function report(ask: Ask, from: number | null, md = false): Promise<string> {
  const out: string[] = [];
  for (const r of REPORTS) {
    const rows = await ask(r.sql(from ?? 0));
    out.push(md ? `## ${r.title}\n\n${r.what}.\n\n${rows.rows.length ? table(rows, true) : '(none)'}\n` : `== ${r.title}: ${r.what}\n${rows.rows.length ? table(rows) : '(none)'}\n`);
  }
  return out.join('\n');
}

export interface DbContext {
  /** a query of the server's database (absent with --file) */
  server?: { ask: Ask; snapshot(): Promise<{ path: string; bytes: number }>; copy(remote: string, local: string): void };
}

/** `gate db …`: 0 when it did what it was asked */
export async function dbCommand(args: string[], ctx: DbContext): Promise<number> {
  const flag = (name: string): string | undefined => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const rest = args.filter((a, i) => !a.startsWith('--') && !['--file', '--since', '--md'].includes(args[i - 1] ?? ''));
  const file = flag('--file');
  const ask: Ask | undefined = file ? async sql => query(file, sql) : ctx.server?.ask;
  if (!ask) throw new Error('db: no server to ask (or give --file FILE)');
  const sub = rest[0];
  if (sub === 'report') {
    const text = await report(ask, since(flag('--since')), !!flag('--md'));
    if (flag('--md')) writeFileSync(flag('--md')!, text);
    else process.stdout.write(`${text}\n`);
    return 0;
  }
  if (sub === 'schema') {
    const r = await ask("SELECT type, name, sql FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY type, name");
    for (const [, , sql] of r.rows) process.stdout.write(`${String(sql)};\n\n`);
    return 0;
  }
  if (sub === 'pull') {
    if (!ctx.server) throw new Error('db pull: copies the server\'s database (no --file)');
    const to = rest[1] ?? 'gate.db';
    const snap = await ctx.server.snapshot();
    ctx.server.copy(snap.path, to);
    process.stdout.write(`${to}: ${(snap.bytes / 1048576).toFixed(1)} MiB, a copy of the server's database (sqlite3 ${to}, or npm run gate -- db report --file ${to})\n`);
    return 0;
  }
  if (!sub) {
    process.stderr.write('gate db: a query ("SELECT …"), report, pull or schema (docs/db.md)\n');
    return 2;
  }
  const r = await ask(rest.join(' '));
  if (args.includes('--json')) process.stdout.write(`${JSON.stringify(r)}\n`);
  else process.stdout.write(`${table(r)}\n${r.truncated ? '(truncated)\n' : ''}`);
  return 0;
}

/** the copy of the snapshot: rsync over the deployment's ssh */
export function copyOver(ssh: string[], target: string, remote: string, local: string): void {
  execFileSync('rsync', ['-a', '-e', ssh.join(' '), `${target}:${remote}`, local], { stdio: 'inherit' });
}
