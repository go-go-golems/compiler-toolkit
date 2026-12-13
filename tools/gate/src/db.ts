// db.ts — the gate's job database (CTK-037): a SQLite record of every request, demand, job, wait, item, end and host
// sample, with each job's CPU time and memory as its host sampled them (hostd.ts). The scheduler never reads it: it is
// a record for questions asked later ("why did that checkpoint wait?", "are the cores we reserve used?"), kept after
// the scheduler's state has pruned the job (two days).
//
//   Recorder    the server's writer (remote.ts): rows from the scheduler's state at every save, items, ends, usage
//               and load samples as they arrive; batched in one transaction per save. A write that fails is logged and
//               skipped; after five in a row it stops recording, and the gate goes on (design §4.2)
//   importState the past: a saved state directory (scheduler.json, lines/) and, optionally, the hosts' job directories,
//               through the same row builders, never overwriting a row (INSERT OR IGNORE)
//   query       a read-only connection's rows (the server's `db` op: `npm run gate -- db "SELECT …"`)
//   snapshot    a consistent copy (VACUUM INTO), for `db pull`
//
// Times are milliseconds since the epoch, durations milliseconds, memory KiB. Every key starts with the server's id
// (the prefix of its job directories), since job and request ids start again with each new state.
//
//   node tools/gate/src/db.ts import --db FILE --state DIR [--jobs DIR]…   fill FILE from a saved state
//   node tools/gate/src/db.ts query --db FILE "SELECT …"                   rows as JSON lines
//
// docs/db.md describes the tables, the views and what each column comes from.

import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { SQLInputValue } from 'node:sqlite';
import { p90Threads } from './usage.ts';
import { fileURLToPath } from 'node:url';
import { Scheduler, type RequestState } from './scheduler.ts';
import type { Job, LogLine } from './types.ts';

export const DB_VERSION = 5;

/** columns added after version 1 (CTK-040): a version-1 file gains them when it opens */
const ADDED: [table: string, column: string, type: string][] = [
  ['jobs', 'cpu_p90', 'REAL'],
  ['jobs', 'charge', 'REAL'],
  ['jobs', 'mem_kb', 'INTEGER'],
  ['host_samples', 'cpu_some', 'REAL'],
  ['host_samples', 'mem_avail_kb', 'INTEGER'],
  ['host_samples', 'mem_total_kb', 'INTEGER'],
  ['host_samples', 'charged', 'REAL'],
  // version 3 (CTK-041): the most workers an elastic job was granted (its measured use is per these)
  ['jobs', 'workers', 'INTEGER'],
  // version 4 (CTK-044): the run-queue wait on the gate's CPUs, what pauses the overcommit (cpu_some is the host's PSI)
  ['host_samples', 'cpu_wait', 'REAL'],
];

const TABLES = `
CREATE TABLE IF NOT EXISTS servers (server TEXT PRIMARY KEY, first_seen INTEGER, source TEXT);
CREATE TABLE IF NOT EXISTS requests (
  server TEXT NOT NULL, id TEXT NOT NULL, requester TEXT, task TEXT, event TEXT, tree TEXT,
  head TEXT, branch TEXT, worktree TEXT, dirty INTEGER, submission_event TEXT, first_request TEXT,
  submitted_at INTEGER, first_start_at INTEGER, finished_at INTEGER, state TEXT, verdict TEXT,
  items_total INTEGER, items_cached INTEGER, items_shared INTEGER, items_run INTEGER,
  config_hash TEXT, selection TEXT, server_code TEXT, superseded_by TEXT,
  PRIMARY KEY (server, id));
CREATE TABLE IF NOT EXISTS judgments (
  server TEXT NOT NULL, request TEXT NOT NULL, verdict TEXT NOT NULL,
  PRIMARY KEY (server, request));
CREATE TABLE IF NOT EXISTS demands (
  server TEXT NOT NULL, request TEXT NOT NULL, idx INTEGER NOT NULL, family TEXT, variant TEXT, arch TEXT, suite TEXT,
  strength TEXT, items INTEGER, cores INTEGER, fixed_ms INTEGER, per_item_ms REAL, timeout_ms INTEGER,
  memory_heavy INTEGER, needs TEXT,
  PRIMARY KEY (server, request, idx));
CREATE TABLE IF NOT EXISTS jobs (
  server TEXT NOT NULL, id TEXT NOT NULL, created_for TEXT, family TEXT, variant TEXT, arch TEXT, suite TEXT,
  tree TEXT, key TEXT, items INTEGER, cores INTEGER, width INTEGER, held TEXT, needs TEXT, memory_heavy INTEGER,
  preemptible INTEGER, est_ms INTEGER, timeout_ms INTEGER, attempt INTEGER, confirm_of TEXT, after TEXT,
  state TEXT, host TEXT, queued_at INTEGER, started_at INTEGER, ended_at INTEGER,
  end_kind TEXT, exit INTEGER, signal TEXT, timed_out INTEGER, stop_reason TEXT, own_ms INTEGER, error TEXT,
  bad INTEGER, preemptions INTEGER, replaced_by TEXT, last_block_kind TEXT, last_block_why TEXT, neighbours TEXT,
  argv TEXT, cpus TEXT, cpu_ms INTEGER, peak_rss_kb INTEGER, peak_procs INTEGER, samples INTEGER,
  cpu_p90 REAL, charge REAL, mem_kb INTEGER, workers INTEGER,
  PRIMARY KEY (server, id));
CREATE TABLE IF NOT EXISTS job_requests (
  server TEXT NOT NULL, job TEXT NOT NULL, request TEXT NOT NULL, demand INTEGER NOT NULL,
  PRIMARY KEY (server, job, request, demand));
CREATE TABLE IF NOT EXISTS job_blocks (server TEXT NOT NULL, job TEXT NOT NULL, at INTEGER, kind TEXT, why TEXT);
CREATE TABLE IF NOT EXISTS job_samples (
  server TEXT NOT NULL, job TEXT NOT NULL, at INTEGER NOT NULL, cpu_ms INTEGER, rss_kb INTEGER, procs INTEGER,
  PRIMARY KEY (server, job, at));
CREATE TABLE IF NOT EXISTS items (
  server TEXT NOT NULL, job TEXT NOT NULL, item TEXT NOT NULL, outcome TEXT, ms INTEGER,
  passed INTEGER, failed INTEGER, skipped INTEGER, at INTEGER,
  PRIMARY KEY (server, job, item));
CREATE TABLE IF NOT EXISTS host_samples (
  server TEXT NOT NULL, host TEXT NOT NULL, at INTEGER NOT NULL, load1 REAL, load5 REAL, load15 REAL, nproc INTEGER,
  allotted INTEGER, running INTEGER, busy REAL, busy_gate REAL, gate_cpus INTEGER, slots INTEGER,
  cpu_some REAL, mem_avail_kb INTEGER, mem_total_kb INTEGER, charged REAL, cpu_wait REAL,
  PRIMARY KEY (server, host, at));
CREATE TABLE IF NOT EXISTS events (
  server TEXT NOT NULL, at INTEGER NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL,
  PRIMARY KEY (server, at, kind, text));
CREATE TABLE IF NOT EXISTS imports (source TEXT, at INTEGER, server TEXT, rows INTEGER);
CREATE INDEX IF NOT EXISTS jobs_started ON jobs (started_at);
CREATE INDEX IF NOT EXISTS jobs_family ON jobs (family);
CREATE INDEX IF NOT EXISTS job_blocks_job ON job_blocks (server, job);
CREATE INDEX IF NOT EXISTS events_at ON events (at);
`;

// the measures a report and an ad-hoc query share (design §5.2): computed, never stored
const VIEWS = `
DROP VIEW IF EXISTS job_times;
CREATE VIEW job_times AS
SELECT j.*,
  started_at - queued_at AS wait_ms,
  ended_at - started_at AS run_ms,
  CASE WHEN own_ms IS NOT NULL AND ended_at IS NOT NULL THEN MAX(0, ended_at - started_at - own_ms) END AS prep_ms,
  MAX(COALESCE(width, cores), cores, 1) AS given,
  CASE WHEN cpu_ms IS NOT NULL AND ended_at > started_at THEN CAST(cpu_ms AS REAL) / (ended_at - started_at) END AS used_cores,
  CASE WHEN cpu_ms IS NOT NULL AND ended_at > started_at
       THEN CAST(cpu_ms AS REAL) / (ended_at - started_at) / MAX(COALESCE(width, cores), cores, 1) END AS use
FROM jobs j;
DROP VIEW IF EXISTS block_spans;
CREATE VIEW block_spans AS
SELECT b.server, b.job, b.kind, b.why, b.at AS from_at,
  COALESCE((SELECT MIN(n.at) FROM job_blocks n WHERE n.server = b.server AND n.job = b.job AND n.at > b.at), j.started_at, j.ended_at) AS to_at
FROM job_blocks b JOIN jobs j ON j.server = b.server AND j.id = b.job
WHERE b.at IS NOT NULL;
`;

/** open (and create, or migrate) a database; read-only opens what is there */
export function openDb(path: string, o: { readOnly?: boolean } = {}): DatabaseSync {
  if (o.readOnly) {
    if (!existsSync(path)) throw new Error(`no database ${path}`);
    return new DatabaseSync(path, { readOnly: true });
  }
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;');
  const v = Number((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);
  if (v > DB_VERSION) {
    db.close();
    throw new Error(`${path} is schema ${v}, newer than this gate's ${DB_VERSION}: not recording`);
  }
  db.exec('BEGIN');
  db.exec(TABLES);
  for (const [t, c, type] of ADDED) {
    const cols = (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map(r => r.name);
    if (!cols.includes(c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${type}`);
  }
  if (v === 1) backfillP90(db);
  db.exec(VIEWS);
  db.exec(`PRAGMA user_version = ${DB_VERSION}`);
  db.exec('COMMIT');
  return db;
}

/** version 1 → 2: each sampled job's 90th-percentile threads, from its samples */
function backfillP90(db: DatabaseSync): void {
  const jobs = db.prepare(`SELECT server, id FROM jobs WHERE cpu_p90 IS NULL AND samples > 0`).all() as { server: string; id: string }[];
  const get = db.prepare(`SELECT at, cpu_ms FROM job_samples WHERE server = ? AND job = ? ORDER BY at`);
  get.setReturnArrays(true);
  const set = db.prepare(`UPDATE jobs SET cpu_p90 = ? WHERE server = ? AND id = ?`);
  for (const j of jobs) {
    const p = p90Threads(get.all(j.server, j.id) as unknown as number[][]);
    if (p !== null) set.run(p, j.server, j.id);
  }
}

// ------------------------------------------------------------------ row builders (the recorder's and the importer's)

type Value = SQLInputValue | undefined | boolean;
const v = (x: Value): SQLInputValue => (x === undefined ? null : typeof x === 'boolean' ? (x ? 1 : 0) : x);
const json = (x: unknown): string | null => (x === undefined || x === null ? null : JSON.stringify(x));

interface Row {
  table: string;
  cols: string[];
  values: SQLInputValue[];
}
const row = (table: string, o: Record<string, Value>): Row => ({ table, cols: Object.keys(o), values: Object.values(o).map(v) });

export function requestRow(server: string, r: RequestState): Row {
  const s = r.spec;
  let total = 0;
  const via = { cache: 0, shared: 0, run: 0 };
  for (const d of r.demands) {
    total += d.spec.items.length;
    for (const x of d.results.values()) via[x.via]++;
  }
  return row('requests', {
    server, id: r.id, requester: s.requester, task: s.task, event: s.event, tree: s.tree,
    head: s.source?.head, branch: s.source?.branch ?? undefined, worktree: s.source?.worktree, dirty: s.source?.dirty,
    submission_event: s.submission?.event, first_request: s.submission?.first,
    submitted_at: r.submittedAt, first_start_at: r.firstStartAt, finished_at: r.finishedAt, state: r.state, verdict: r.verdict,
    items_total: total, items_cached: via.cache, items_shared: via.shared, items_run: via.run,
    config_hash: s.config?.hash, selection: json(s.selection), server_code: s.serverCode, superseded_by: r.supersededBy,
  });
}

export function demandRows(server: string, r: RequestState): Row[] {
  return r.spec.demands.map((d, idx) =>
    row('demands', {
      server, request: r.id, idx, family: d.family, variant: d.variant, arch: d.arch, suite: d.suite, strength: d.strength,
      items: d.items.length, cores: d.cores, fixed_ms: d.fixedMs, per_item_ms: d.perItemMs, timeout_ms: d.timeoutMs,
      memory_heavy: !!d.memoryHeavy, needs: json(d.needs?.length ? d.needs : undefined),
    }),
  );
}

export function jobRow(server: string, j: Job, held?: number[]): Row {
  return row('jobs', {
    server, id: j.id, created_for: j.createdFor, family: j.family, variant: j.variant, arch: j.arch, suite: j.suite,
    tree: j.tree, key: j.key, items: j.items.length, cores: j.cores, width: j.width, held: json(held),
    needs: json(j.needs.length ? j.needs : undefined), memory_heavy: !!j.memoryHeavy, preemptible: j.preemptible,
    est_ms: Math.round(j.fixedMs + j.perItemMs * j.items.length), timeout_ms: j.timeoutMs, attempt: j.attempt,
    confirm_of: j.confirmOf, after: json(j.after.length ? j.after : undefined), state: j.state, host: j.host,
    queued_at: j.queuedAt, started_at: j.startedAt, ended_at: j.endedAt, stop_reason: j.stopReason, bad: j.bad,
    preemptions: j.preemptions, replaced_by: j.replacedBy, last_block_kind: j.lastBlock?.kind ?? j.blockKind,
    last_block_why: j.lastBlock?.why ?? j.blocked, neighbours: json(j.neighbours), charge: j.charge, mem_kb: j.memKb, workers: j.workersMost ?? null,
  });
}

/** what a job's host measured (hostd.ts): CPU of its process tree (cumulative ms), resident KiB, processes */
export interface Usage {
  cpuMs: number;
  peakRssKb: number;
  peakProcs: number;
  /** [at, cpuMs (cumulative), rssKb, procs] */
  samples: [number, number, number, number][];
}

/** a job's end as its host reported it (remote.ts EndFile), with the driver's kind and error */
export interface EndFacts {
  kind?: string;
  exit?: number | null;
  signal?: string | null;
  timedOut?: boolean;
  ms?: number;
  error?: string;
  usage?: Usage;
}

function endUpdate(server: string, job: string, e: EndFacts): { sql: string; values: SQLInputValue[] } {
  const set: Record<string, Value> = {};
  if (e.kind !== undefined) set['end_kind'] = e.kind;
  if (e.exit !== undefined) set['exit'] = e.exit;
  if (e.signal !== undefined) set['signal'] = e.signal;
  if (e.timedOut !== undefined) set['timed_out'] = e.timedOut;
  if (e.ms !== undefined && e.ms > 0) set['own_ms'] = Math.round(e.ms);
  if (e.error !== undefined) set['error'] = e.error;
  if (e.usage) {
    set['cpu_ms'] = Math.round(e.usage.cpuMs);
    set['peak_rss_kb'] = Math.round(e.usage.peakRssKb);
    set['peak_procs'] = e.usage.peakProcs;
    set['samples'] = e.usage.samples.length;
    const p = p90Threads(e.usage.samples);
    if (p !== null) set['cpu_p90'] = p;
  }
  const cols = Object.keys(set);
  return { sql: `UPDATE jobs SET ${cols.map(c => `${c} = ?`).join(', ')} WHERE server = ? AND id = ?`, values: [...Object.values(set).map(v), server, job] };
}

const itemRow = (server: string, job: string, rec: Record<string, unknown>, at: number | null): Row =>
  row('items', {
    server, job, item: String(rec['item']), outcome: rec['outcome'] as string | undefined,
    ms: typeof rec['ms'] === 'number' ? Math.round(rec['ms']) : undefined,
    passed: typeof rec['passed'] === 'number' ? rec['passed'] : undefined,
    failed: typeof rec['failed'] === 'number' ? rec['failed'] : undefined,
    skipped: typeof rec['skipped'] === 'number' ? rec['skipped'] : undefined, at,
  });

const sampleRows = (server: string, job: string, samples: Usage['samples']): Row[] =>
  samples.map(([at, cpu_ms, rss_kb, procs]) => row('job_samples', { server, job, at, cpu_ms, rss_kb, procs }));

/** a waiting reason without its changing numbers ("free in about 79 s" and "… 61 s" are the same reason) */
export const reasonOf = (why: string | undefined): string => (why ?? '').replace(/\d+(\.\d+)?\s*(ms|s|min|h|%)(?=\W|$)/g, '#$2');

// ------------------------------------------------------------------ writing

class Writer {
  private stmts = new Map<string, ReturnType<DatabaseSync['prepare']>>();
  declare readonly db: DatabaseSync;
  constructor(db: DatabaseSync) {
    this.db = db;
  }

  put(r: Row, mode: 'ignore' | 'replace' | 'upsert'): number {
    const key = `${mode}:${r.table}:${r.cols.join(',')}`;
    let st = this.stmts.get(key);
    if (!st) {
      const ph = r.cols.map(() => '?').join(', ');
      const pk = PK[r.table]!;
      const sql =
        mode === 'upsert'
          ? `INSERT INTO ${r.table} (${r.cols.join(', ')}) VALUES (${ph}) ON CONFLICT (${pk.join(', ')}) DO UPDATE SET ${r.cols.filter(c => !pk.includes(c)).map(c => `${c} = excluded.${c}`).join(', ')}`
          : `INSERT OR ${mode === 'ignore' ? 'IGNORE' : 'REPLACE'} INTO ${r.table} (${r.cols.join(', ')}) VALUES (${ph})`;
      st = this.db.prepare(sql);
      this.stmts.set(key, st);
    }
    return Number(st.run(...r.values).changes);
  }

  exec(sql: string, values: SQLInputValue[]): number {
    let st = this.stmts.get(sql);
    if (!st) {
      st = this.db.prepare(sql);
      this.stmts.set(sql, st);
    }
    return Number(st.run(...values).changes);
  }

  tx<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try {
      const out = fn();
      this.db.exec('COMMIT');
      return out;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
}

const PK: Record<string, string[]> = {
  servers: ['server'],
  requests: ['server', 'id'],
  judgments: ['server', 'request'],
  demands: ['server', 'request', 'idx'],
  jobs: ['server', 'id'],
  job_requests: ['server', 'job', 'request', 'demand'],
  job_samples: ['server', 'job', 'at'],
  items: ['server', 'job', 'item'],
  host_samples: ['server', 'host', 'at'],
  events: ['server', 'at', 'kind', 'text'],
  job_blocks: [],
  imports: [],
};

/** the live writer: what the server's driver (remote.ts) calls */
export class Recorder {
  readonly path: string;
  private w: Writer | null;
  private server = '';
  private log: (line: string) => void;
  private failures = 0;
  /** the last signature written of each request and job: a row is written again only when it changed */
  private seen = new Map<string, string>();
  /** the last waiting reason recorded of each queued job */
  private reasons = new Map<string, string>();
  /** rows that arrived between saves (items, samples, load): written by the next save, or within a second by flush,
   * whichever comes first, so an idle server keeps nothing unwritten for long */
  private queue: (() => void)[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  /** time spent writing, for the server's log */
  spentMs = 0;
  writes = 0;

  constructor(path: string, o: { log?: (line: string) => void } = {}) {
    this.path = path;
    this.log = o.log ?? (() => {});
    try {
      this.w = new Writer(openDb(path));
    } catch (e) {
      this.log(`db: ${(e as Error).message}`);
      this.w = null;
    }
  }

  get active(): boolean {
    return this.w !== null;
  }

  /** guarded: a failure is logged and skipped; five in a row stop the recording (design §4.2) */
  private guard(what: string, fn: (w: Writer) => void): void {
    if (!this.w) return;
    const t0 = performance.now();
    try {
      fn(this.w);
      this.failures = 0;
    } catch (e) {
      this.failures++;
      this.log(`db: ${what}: ${(e as Error).message}${this.failures >= 5 ? '; five failures in a row: recording stops until the server restarts' : ''}`);
      if (this.failures >= 5) this.close();
    } finally {
      this.spentMs += performance.now() - t0;
      this.writes++;
    }
  }

  /** the server whose rows follow; a state never recorded is imported first (its past: design §5.3) */
  begin(server: string, sched: Scheduler, linesDir: string, held: (job: string) => number[] | undefined, now: number): void {
    this.server = server;
    this.guard('begin', w => {
      const known = w.db.prepare('SELECT source FROM servers WHERE server = ?').get(server) as { source: string } | undefined;
      if (!known || known.source !== 'live') {
        const n = importInto(w, server, sched, linesDir, [], held, `live start of ${server}`, now);
        this.log(`db: ${this.path}: imported the state of ${server} (${n} rows)`);
      }
      w.put(row('servers', { server, first_seen: now, source: 'live' }), 'upsert');
    });
  }

  /** Live terminal decisions only. Keep evaluation inside the optional recorder's failure boundary. */
  judgment(request: string, evaluate: () => 'pass' | 'fail' | undefined): void {
    this.guard('judgment', w => {
      const verdict = evaluate();
      if (verdict) w.put(row('judgments', { server: this.server, request, verdict }), 'ignore');
    });
  }

  /** every request and job whose content changed, the waiting reasons that changed, the log since the last save */
  sync(sched: Scheduler, held: (job: string) => number[] | undefined, now: number): void {
    this.guard('sync', w =>
      w.tx(() => {
        this.drain();
        for (const r of sched.requests.values()) {
          const sig = `${r.state}|${r.firstStartAt}|${r.finishedAt}|${r.verdict}|${r.supersededBy ?? ''}`;
          const k = `r:${r.id}`;
          if (this.seen.get(k) === sig) continue;
          if (!this.seen.has(k)) for (const d of demandRows(this.server, r)) w.put(d, 'ignore');
          w.put(requestRow(this.server, r), 'upsert');
          this.seen.set(k, sig);
        }
        for (const j of sched.jobs.values()) {
          const sig = `${j.state}|${j.startedAt}|${j.endedAt}|${j.attempt}|${j.host}|${j.width}|${j.workers}|${j.dependents.length}|${j.bad}|${j.preemptions}|${j.replacedBy}|${j.lastBlock?.kind}|${reasonOf(j.lastBlock?.why)}`;
          const k = `j:${j.id}`;
          if (this.seen.get(k) !== sig) {
            w.put(jobRow(this.server, j, held(j.id)), 'upsert');
            for (const d of j.dependents) w.put(row('job_requests', { server: this.server, job: j.id, request: d.request, demand: d.demand }), 'ignore');
            this.seen.set(k, sig);
          }
          if (j.state === 'queued') {
            const reason = `${j.blockKind ?? 'none'}|${reasonOf(j.blocked)}`;
            if (this.reasons.get(j.id) !== reason) {
              w.put(row('job_blocks', { server: this.server, job: j.id, at: now, kind: j.blockKind ?? 'none', why: j.blocked ?? '' }), 'ignore');
              this.reasons.set(j.id, reason);
            }
          } else this.reasons.delete(j.id);
        }
        for (const l of sched.log as LogLine[]) w.put(row('events', { server: this.server, at: l.at, kind: l.kind, text: l.text }), 'ignore');
      }),
    );
  }

  private enqueue(fn: () => void): void {
    if (!this.w) return;
    this.queue.push(fn);
    if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => this.flush(), 1_000);
      this.flushTimer.unref?.();
    }
  }

  /** the queued rows, in one transaction (a save does the same before its own rows) */
  flush(): void {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    if (!this.queue.length) return;
    this.guard('flush', w => w.tx(() => this.drain()));
  }

  private drain(): void {
    for (const fn of this.queue.splice(0)) fn();
  }

  /** how long each item of a family took on an architecture, ms: the longest of its runs that started since `since`
   * (CTK-JS-010: a suite run one item per process starts its longest items first). Empty when not recording */
  itemTimes(family: string, variant: string, arch: string, since: number): Map<string, number> {
    const out = new Map<string, number>();
    this.flush();
    this.guard('item times', w => {
      const rows = w.db
        .prepare(`SELECT i.item AS item, MAX(i.ms) AS ms FROM items i JOIN jobs j ON j.server = i.server AND j.id = i.job WHERE j.family = ? AND coalesce(j.variant, '') = ? AND j.arch = ? AND j.started_at >= ? AND i.ms IS NOT NULL GROUP BY i.item`)
        .all(family, variant, arch, since) as { item: string; ms: number }[];
      for (const r of rows) out.set(r.item, r.ms);
    });
    return out;
  }

  /** a finished item's line, as it arrived */
  item(job: string, rec: Record<string, unknown>, at: number): void {
    this.enqueue(() => this.w?.put(itemRow(this.server, job, rec, at), 'ignore'));
  }

  /** samples of a running job's usage (hostd's `usage` event) */
  usage(job: string, samples: Usage['samples']): void {
    this.enqueue(() => {
      for (const s of sampleRows(this.server, job, samples)) this.w?.put(s, 'ignore');
    });
  }

  /** a job's end: written at once, with the job's row as it is now */
  end(j: Job, e: EndFacts, held: number[] | undefined): void {
    this.guard('end', w =>
      w.tx(() => {
        this.drain();
        w.put(jobRow(this.server, j, held), 'upsert');
        const u = endUpdate(this.server, j.id, e);
        if (u.values.length > 2) w.exec(u.sql, u.values);
        if (e.usage) for (const s of sampleRows(this.server, j.id, e.usage.samples)) w.put(s, 'ignore');
      }),
    );
  }

  /** a host's load sample, with the cores its running jobs were given and how many ran, and its busy CPUs since the
   * last sample (/proc/stat: all of them, and the gate's) */
  load(host: string, at: number, load: number[], nproc: number, allotted: number, running: number, cpu?: { busy?: number; busyGate?: number; gateCpus?: number; slots?: number; cpuSome?: number | null; cpuWait?: number | null; memAvailKb?: number; memTotalKb?: number; charged?: number }): void {
    this.enqueue(() => this.w?.put(row('host_samples', { server: this.server, host, at, load1: load[0], load5: load[1], load15: load[2], nproc, allotted, running, busy: cpu?.busy, busy_gate: cpu?.busyGate, gate_cpus: cpu?.gateCpus, slots: cpu?.slots, cpu_some: cpu?.cpuSome ?? undefined, cpu_wait: cpu?.cpuWait ?? undefined, mem_avail_kb: cpu?.memAvailKb, mem_total_kb: cpu?.memTotalKb, charged: cpu?.charged }), 'ignore'));
  }

  close(): void {
    this.flush();
    try {
      this.w?.db.close();
    } catch {
      // closed already
    }
    this.w = null;
  }
}

// ------------------------------------------------------------------ the past

function readLines(file: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const line of readFileSync(file, 'utf8').split('\n'))
    if (line.trim())
      try {
        out.push(JSON.parse(line) as Record<string, unknown>);
      } catch {
        // a torn last line
      }
  return out;
}

const readJson = (file: string): Record<string, unknown> | null => {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
};

/** how a job ended, from its end file (remote.ts's rule for the kind) */
function endFacts(end: Record<string, unknown>): EndFacts {
  const kind = end['infra'] ? 'infra' : end['setup'] ? 'setup' : end['stopped'] ? 'stopped' : 'done';
  const error = (end['infra'] ?? end['setup'] ?? end['error']) as string | undefined;
  return {
    kind,
    exit: end['exit'] as number | null,
    signal: end['signal'] as string | null,
    timedOut: !!end['timedOut'],
    ms: typeof end['ms'] === 'number' ? end['ms'] : undefined,
    ...(error ? { error } : {}),
    ...(end['usage'] ? { usage: end['usage'] as Usage } : {}),
  };
}

function importInto(w: Writer, server: string, sched: Scheduler, linesDir: string, jobsDirs: string[], held: (job: string) => number[] | undefined, source: string, now: number): number {
  return w.tx(() => {
    let n = 0;
    n += w.put(row('servers', { server, first_seen: Math.min(...[...sched.requests.values()].map(r => r.submittedAt), now), source }), 'ignore');
    for (const r of sched.requests.values()) {
      n += w.put(requestRow(server, r), 'ignore');
      for (const d of demandRows(server, r)) n += w.put(d, 'ignore');
    }
    const blocked = w.db.prepare('SELECT 1 FROM job_blocks WHERE server = ? AND job = ? LIMIT 1');
    for (const j of sched.jobs.values()) {
      n += w.put(jobRow(server, j, held(j.id)), 'ignore');
      for (const d of j.dependents) n += w.put(row('job_requests', { server, job: j.id, request: d.request, demand: d.demand }), 'ignore');
      // the last reason it waited: when it began is not known
      if (j.lastBlock && !blocked.get(server, j.id))
        n += w.put(row('job_blocks', { server, job: j.id, at: null, kind: j.lastBlock.kind, why: j.lastBlock.why }), 'ignore');
    }
    for (const l of sched.log as LogLine[]) n += w.put(row('events', { server, at: l.at, kind: l.kind, text: l.text }), 'ignore');
    if (existsSync(linesDir))
      for (const f of readdirSync(linesDir)) {
        const id = f.replace(/\.(jsonl|end\.json)$/, '');
        if (f.endsWith('.jsonl')) for (const rec of readLines(join(linesDir, f))) if (typeof rec['item'] === 'string') n += w.put(itemRow(server, id, rec, null), 'ignore');
        if (f.endsWith('.end.json')) {
          const end = readJson(join(linesDir, f));
          if (!end) continue;
          const u = endUpdate(server, id, endFacts(end));
          // only where the live record has no end yet
          if (u.values.length > 2) n += w.exec(`${u.sql} AND end_kind IS NULL`, u.values);
          if (end['usage']) for (const s of sampleRows(server, id, (end['usage'] as Usage).samples)) n += w.put(s, 'ignore');
        }
      }
    for (const dir of jobsDirs) {
      if (!existsSync(dir)) continue;
      for (const name of readdirSync(dir)) {
        const m = /^([0-9a-f]+)-(j\d+)$/.exec(name);
        if (!m || m[1] !== server) continue;
        const id = m[2]!;
        const job = readJson(join(dir, name, 'job.json'));
        if (job) n += w.exec('UPDATE jobs SET argv = COALESCE(argv, ?), cpus = COALESCE(cpus, ?) WHERE server = ? AND id = ?', [json(job['argv']), (job['cpus'] as string | undefined) ?? null, server, id]);
        const usage = readJson(join(dir, name, 'usage.json')) as Usage | null;
        if (usage) {
          n += w.exec('UPDATE jobs SET cpu_ms = ?, peak_rss_kb = ?, peak_procs = ?, samples = ? WHERE server = ? AND id = ? AND cpu_ms IS NULL', [Math.round(usage.cpuMs), Math.round(usage.peakRssKb), usage.peakProcs, usage.samples.length, server, id]);
          for (const s of sampleRows(server, id, usage.samples)) n += w.put(s, 'ignore');
        }
        const end = readJson(join(dir, name, 'end.json'));
        if (end) {
          const u = endUpdate(server, id, endFacts(end));
          if (u.values.length > 2) n += w.exec(`${u.sql} AND end_kind IS NULL`, u.values);
        }
      }
    }
    w.put(row('imports', { source, at: now, server, rows: n }), 'ignore');
    return n;
  });
}

/** fill a database from a saved state directory (scheduler.json, lines/) and the hosts' job directories; a row
 * already there is kept (a second import adds only what is new). Returns the server's id and the rows written */
export function importState(dbPath: string, stateDir: string, jobsDirs: string[] = [], now = Date.now()): { server: string; rows: number } {
  const snap = JSON.parse(readFileSync(join(stateDir, 'scheduler.json'), 'utf8')) as { serverId: string; scheduler: unknown; cores?: Record<string, number[]> };
  const sched = Scheduler.restore(snap.scheduler);
  const cores = snap.cores ?? {};
  const db = openDb(dbPath);
  try {
    const rows = importInto(new Writer(db), snap.serverId, sched, join(stateDir, 'lines'), jobsDirs, id => cores[id], resolve(stateDir), now);
    return { server: snap.serverId, rows };
  } finally {
    db.close();
  }
}

// ------------------------------------------------------------------ reading

/** a read-only query's rows (at most `limit`); a statement that writes fails (the connection is read-only) */
export function query(dbPath: string, sql: string, params: SQLInputValue[] = [], limit = 10_000): { columns: string[]; rows: unknown[][]; truncated: boolean } {
  const db = openDb(dbPath, { readOnly: true });
  try {
    const st = db.prepare(sql);
    const columns = st.columns().map(c => c.name);
    const rows: unknown[][] = [];
    let truncated = false;
    st.setReturnArrays(true);
    for (const r of st.iterate(...params) as Iterable<unknown[]>) {
      if (rows.length >= limit) {
        truncated = true;
        break;
      }
      rows.push(r);
    }
    return { columns, rows, truncated };
  } finally {
    db.close();
  }
}

/** a consistent copy of the database, for `db pull` */
export function snapshot(dbPath: string, to: string): void {
  rmSync(to, { force: true });
  const db = openDb(dbPath, { readOnly: true });
  try {
    db.prepare('VACUUM INTO ?').run(to);
  } finally {
    db.close();
  }
}

// ------------------------------------------------------------------ the command line

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (name: string): string[] => args.flatMap((a, i) => (a === name && args[i + 1] ? [args[i + 1]!] : []));
  const cmd = args[0];
  const dbPath = opt('--db')[0];
  if (!dbPath || (cmd !== 'import' && cmd !== 'query')) {
    process.stderr.write('usage: node tools/gate/src/db.ts import --db FILE --state DIR [--jobs DIR]…\n       node tools/gate/src/db.ts query --db FILE "SELECT …"\n');
    process.exit(2);
  }
  if (cmd === 'import') {
    for (const state of opt('--state')) {
      const t0 = Date.now();
      const r = importState(dbPath, state, opt('--jobs'));
      process.stdout.write(`${state}: server ${r.server}, ${r.rows} rows in ${((Date.now() - t0) / 1000).toFixed(1)} s\n`);
    }
  } else {
    const sql = args.filter((a, i) => i > 0 && a !== '--db' && args[i - 1] !== '--db').join(' ');
    const r = query(dbPath, sql);
    process.stdout.write(`${JSON.stringify(r.columns)}\n`);
    for (const x of r.rows) process.stdout.write(`${JSON.stringify(x)}\n`);
    if (r.truncated) process.stdout.write('… truncated\n');
  }
}
