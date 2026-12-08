---
Title: 'The gate''s job database: design and implementation guide'
Ticket: CTK-037
Status: active
Topics:
    - gate
    - timing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "A SQLite record, kept by gated, of every request, job, wait, item, end and host sample, with each job's CPU time and memory from its host; filled from the saved state for the past; read with `gate db`."
LastUpdated: 2026-12-08T16:20:27.538380241-05:00
WhatFor: ""
WhenToUse: ""
---

# The gate's job database: design and implementation guide

## 1. Summary

gated (the gate's server on uu) decides when and where every test job runs, and keeps what it needs to decide in
`state/scheduler.json`. That file is not a record. It keeps a job two days after it ends and then prunes it, with its
item lines. It overwrites a waiting job's reason every scheduling pass. And it never knew how much CPU or memory a job
used. So questions like "why did that checkpoint take 45 minutes?", "are the cores we reserve for a job used?" or "what
did the memory-heavy rule cost this week?" are answered by hand, from logs, or not at all.

This ticket adds a **job database**: one SQLite file beside the state (`state/gate.db`), written by the server, holding:
- every request, demand, job, attempt, item and end;
- every change of a waiting job's reason, with its time;
- each host's load samples;
- for every job, the CPU time and resident memory of its process tree, sampled every second on its host by the executor.

The past is imported from the saved state and the job directories. `npm run gate -- db` reads it, with a query, canned
reports, or a copy of the file to analyse locally.

The second part of the ticket (§9) uses it to put numbers on the facts of CTK-036 (timed runs) and of the assessment
that led to this ticket.

## 2. The question

CTK-036's design doc (`compiler-toolkit-wt/timing-design`, `ttmp/2026/12/08/CTK-036--…/design-doc/01-…md`) reconstructed
one afternoon from `server.log`, the job directories and `scheduler.json`, with a script per question. It left
placeholders where the data was not yet there (`R1454_END`, `J1456_*`, `IDLE_TOTAL`), and some of its claims rest on
code reading, not measurement. The clearest example is F1: "the build … gets one core". Nothing records how many cores a
job used.

The assessment that started this ticket read the same state for all 1,175 jobs that had ended since the server's
deployment on 2026-12-07 (scripts in the CTK-032 session's scratchpad, reproduced in this ticket's `scripts/`):

- jobs on uu waited 9,138 minutes in all, for about 1,900 minutes of running;
- 407 of them waited 10 minutes or more, while the host's allotted cores averaged 9.9 of 12;
- for itemized suites, the sum of item times over the job's wall time was about 0.4–0.9 for jobs allotted 2 cores.

That last figure suggests reservations, not work, fill uu. It is a proxy: item times are not CPU time, and a suite run
whole reports no items. The user's own observation was "we really spent so much time on jobs that were taking 30+
minutes and using only a single core".

What we need is a record that answers, for any job:
- when it was queued, started and ended;
- why it waited, with how long for each reason;
- the cores it was given, and the CPU it actually used over time;
- its peak memory;
- how its time split between preparing (tree, node_modules, enforcement copy) and running;
- which requests it served.

And for any host and period: cores reserved against cores used.

## 3. What exists, and what is lost

| source (on uu, `~/ctk-uu/gated/`) | holds | lost when |
|---|---|---|
| `state/scheduler.json` (one JSON, about 48 MB) | requests (spec, submitted, first start, finished, verdict), jobs (family, items, cores, width, needs, queued, started, ended, attempt, host, `lastBlock`, neighbours), evidence, per-requester usage, per-family history, the scheduler's log (submit, done, retry, timeout, preempt…), counters | requests and jobs two days after they end (`Remote.prune`, `Scheduler.prune(now, 2 days)`); the log likewise |
| `state/lines/jN.jsonl`, `jN.end.json` | each finished item's record line (`outcome`, `ms`, counts); the job's end as its host reported it | with the job |
| `jobs/<server>-jN/` (on each host) | `job.json` (argv, cpus, timeout, tree), `status.json` (agent pid, start), `end.json`, `log`, `agent.log`, `results.jsonl` | when the executor prunes them (`Hostd.prune`, hourly) |
| `server.log` | submissions, stops, cancels, restarts | rewritten at each server start |
| `state.phase4-20261207/` | the previous server's state (CTK-029 phase 4) | kept by hand |

Never recorded anywhere:
- CPU time;
- memory;
- each change of a waiting job's reason. Only the last, `Job.lastBlock`, survives, and only since CTK-035;
- the cores other work used while a job ran. The load average is sampled every 10 s but kept only for the dashboard's
  window.

`sar` is installed on uu but disabled (`/etc/default/sysstat`: `ENABLED="false"`). Turning it on needs root, and it
would give host totals, not per job.

On 2026-12-08 at 21:23 UTC, before this design, the state, the previous state, the job directories and `server.log` were
copied to `~/ctk-uu/gate-history/20261208T2123Z/` (303 MB), so that the first two days survive the server's pruning
until they are imported.

## 4. Principles

1. **Record facts; compute in SQL.** Each table holds what happened (a time, a size, a reason, a sample), not a
   metric. A question asked later, such as "cores used against cores reserved per family", is a query, not a new
   field.
2. **The database never changes what the gate does.** The scheduler does not read it. A failed write is logged and
   skipped, and after repeated failures recording stops until the server restarts; the gate goes on. Deleting the file
   loses history, nothing else.
3. **One writer.** Only the server process writes, in WAL mode. Readers (the `db` command, a copy for local analysis)
   open it read-only.
4. **One path for the past and the present.** The importer that fills the database from a saved state and the job
   directories is the same code the live recorder uses (same row builders). So a backfilled job and a live one have the
   same shape, and a test can compare the two.
5. **Measure where every tree is measured.** CPU and memory are sampled by the executor (`src/hostd.ts`), which is the
   deployed gate's code, not by the job's agent (`job.ts`), which runs from the tree under test. That way every job is
   measured from the deployment on, whatever its tree.
6. **No dependency.** `node:sqlite` is built into Node ≥ 22.13 (the gate requires ≥ 22.18). uu runs 24.18.0 (SQLite
   3.53.1), the laptop 24.18.0, bling 26.8.1.

## 5. The design

### 5.1 Where

`<state>/gate.db`, beside `scheduler.json`: on uu `~/ctk-uu/gated/state/gate.db`. It is opened when the server
starts (`Remote` constructor) unless `--no-db`, with these settings:
- `journal_mode=WAL`;
- `synchronous=NORMAL`, which in WAL mode commits without an fsync;
- `foreign_keys=OFF`, so that rows may arrive in any order.

The schema carries `user_version`. A newer server migrates an older file forward; an older server refuses a newer file
(it records nothing and says so in the log).

Each server has a `serverId`, the prefix of its job directories (`0cfb9f`). Every row's key starts with it, because job
ids (`j1420`) restart with each new state.

### 5.2 Schema

Times are milliseconds since the epoch (`INTEGER`), durations milliseconds, memory KiB. JSON columns hold what is not
queried often.

```sql
CREATE TABLE servers  (server TEXT PRIMARY KEY, first_seen INTEGER, code TEXT, source TEXT);   -- source: 'live' | an import's path
CREATE TABLE requests (server TEXT, id TEXT, requester TEXT, task TEXT, event TEXT, tree TEXT,
                       commit_ TEXT, branch TEXT, worktree TEXT, submission_event TEXT, first_request TEXT,
                       submitted_at INTEGER, first_start_at INTEGER, finished_at INTEGER,
                       state TEXT, verdict TEXT, items_total INTEGER, items_from_evidence INTEGER,
                       config_hash TEXT, selection TEXT /*json*/, server_code TEXT,
                       PRIMARY KEY (server, id));
CREATE TABLE demands  (server TEXT, request TEXT, idx INTEGER, family TEXT, variant TEXT, arch TEXT, suite TEXT,
                       strength TEXT, items INTEGER, cores INTEGER, fixed_ms INTEGER, per_item_ms REAL, timeout_ms INTEGER,
                       memory_heavy INTEGER, needs TEXT /*json*/, PRIMARY KEY (server, request, idx));
CREATE TABLE jobs     (server TEXT, id TEXT, created_for TEXT, family TEXT, variant TEXT, arch TEXT, suite TEXT,
                       tree TEXT, key TEXT, items INTEGER, cores INTEGER, width INTEGER, cpus TEXT,
                       needs TEXT /*json*/, memory_heavy INTEGER, preemptible INTEGER,
                       est_ms INTEGER, timeout_ms INTEGER, attempt INTEGER, confirm_of TEXT, after TEXT /*json*/,
                       state TEXT, host TEXT, queued_at INTEGER, started_at INTEGER, ended_at INTEGER,
                       end_kind TEXT, exit INTEGER, signal TEXT, timed_out INTEGER, stop_reason TEXT,
                       own_ms INTEGER, error TEXT, bad INTEGER, preemptions INTEGER, replaced_by TEXT,
                       last_block_kind TEXT, last_block_why TEXT, neighbours TEXT /*json*/,
                       cpu_ms INTEGER, peak_rss_kb INTEGER, peak_procs INTEGER, samples INTEGER,
                       PRIMARY KEY (server, id));
CREATE TABLE job_requests (server TEXT, job TEXT, request TEXT, demand INTEGER, PRIMARY KEY (server, job, request, demand));
CREATE TABLE job_blocks   (server TEXT, job TEXT, at INTEGER, kind TEXT, why TEXT);       -- each change while queued
CREATE TABLE job_samples  (server TEXT, job TEXT, at INTEGER, cpu_ms INTEGER, rss_kb INTEGER, procs INTEGER); -- cumulative cpu
CREATE TABLE items    (server TEXT, job TEXT, item TEXT, outcome TEXT, ms INTEGER, passed INTEGER, failed INTEGER,
                       skipped INTEGER, at INTEGER, PRIMARY KEY (server, job, item));
CREATE TABLE host_samples (server TEXT, host TEXT, at INTEGER, load1 REAL, load5 REAL, load15 REAL, nproc INTEGER,
                       allotted INTEGER /*the cores gated's running jobs were given*/, running INTEGER);
CREATE TABLE events   (server TEXT, at INTEGER, kind TEXT, text TEXT);                    -- the scheduler's log
CREATE TABLE imports  (source TEXT, at INTEGER, server TEXT, rows INTEGER);
```

Indexes: `jobs(started_at)`, `jobs(family)`, `job_blocks(server, job)`, `job_samples(server, job)`,
`items(server, job)`, `host_samples(host, at)`, `events(at)`.

**Views** compute the common measures, so that a report and an ad-hoc query agree:
- `job_times`: per job, `wait_ms = started_at - queued_at`, `run_ms = ended_at - started_at`, `prep_ms = run_ms - own_ms`
  (the tree, node_modules and the enforcement copy), `used_cores = cpu_ms / run_ms`,
  `use = used_cores / max(width, cores, 1)`, and `est_ms` against `run_ms`;
- `block_spans`: per job and reason, the time spent, from consecutive `job_blocks` rows (the last until `started_at`).

### 5.3 Recording, live

A `Recorder` (`src/db.ts`) is given to `Remote` (`RemoteOptions.db`). It is called at five points, all in
`src/remote.ts`:

| when | what it records | how |
|---|---|---|
| `save()` (at most once a second, after every change) | requests, demands, jobs, job_requests: the rows whose content changed since the last save | it walks `sched.requests` and `sched.jobs`, comparing a short signature of each (state, times, attempt, host, verdict, blocked) with the last one written |
| the same pass, queued jobs | `job_blocks`: a row when a queued job's `blockKind` changes, or its `blocked` text changes in more than its numbers ("free in about 79 s" → "… 61 s" is no change) | the same walk |
| `event` `item` | `items`, with the time it arrived | the line's fields |
| `event` `end` | `jobs` end columns and usage totals; `job_samples` from the end's `usage.samples` | `EndFile` and its new `usage` |
| `event` `load` | `host_samples`, with the cores gated's running jobs were given then and how many ran | as received |
| `event` `usage` | `job_samples` while the job runs | as received |
| the scheduler's `log` (in the save pass) | `events` since the last one written | by position and time |

Syncing from the scheduler's state, rather than hooking each place that changes a job (carve, continue, confirm, retry,
preempt, supersede, cancel), records every change by construction, at most a second late. That granularity is the
snapshot's, which the scheduler already accepts for its own restarts.

Writes are batched: the recorder queues rows and writes them in one transaction per save, and at once for an end, so
that a crash loses at most a second.

**A server's own state, imported at its start.** When the server starts on a state whose `serverId` the database has
not seen from this server ("live"), or never saw at all, the recorder first imports the state (§5.5). So the first
deployment fills the database with everything the state still holds, without a separate step.

### 5.4 CPU and memory: the executor's sampler

`Hostd` (`src/hostd.ts`) gains `measure()` on a 1-second timer, which does nothing unless it tracks a running job (the parsing and summing are `src/usage.ts`). Each pass:

1. reads `/proc/[0-9]*/stat` once, giving each process's pid, ppid, `utime`, `stime`, `cutime`, `cstime` and `rss`;
2. for each tracked job, takes the agent's pid from `status.json`, collects the agent and its descendants by ppid, and
   sums:
   - `cpu = Σ (utime + stime + cutime + cstime)` in clock ticks, converted to ms with `CLK_TCK` (from `getconf CLK_TCK`
     once; 100 on both hosts);
   - `rss = Σ rss × page size`;
   - `procs = the count`;
3. keeps the job's cumulative CPU monotonic: the maximum of this and the last value, since a process that exits moves
   its time into its parent's `cutime` only when reaped;
4. records `[at, cpu_ms, rss_kb, procs]`.

Every 10 s, with the load sample, it sends `{"ev":"usage","id","samples":[…]}` for each job with new samples. At a job's
end it adds `usage: {cpuMs, peakRssKb, peakProcs, samples}` to the end it sends, and writes the same to the job
directory as `usage.json`. The server writes the end to `lines/jN.end.json` as today, so the usage is also kept with the
state.

What the sum includes:
- **Included:** the agent (`job.ts`), `strace` and the traced runner of an enforced job, every compiler and test
  process, and the timed command.
- **Partly missed:** the time of a process re-parented to init (a daemon a test starts and does not wait for), and at
  most about the last second of a job's CPU, since it is not sampled after the last pass (a last pass runs when the
  job's end appears, but the agent has usually exited by then).
- **RSS:** the tree's resident set at the sample. It counts shared pages once per process, so it is an upper bound of
  the memory the job used. VmHWM per process is not summed: the peaks of different processes are at different times.

The pass costs one `readdir` of `/proc` and one small read per process: about 600–1,000 processes on uu, a few ms a
second. A first draft sampled every 2 s; one second halves what a short job's last moments lose, for about 0.5 % of a
core while jobs run.

### 5.5 Backfill

`src/db-import.ts`, with the same row builders as the recorder:

```text
node tools/gate/src/db.ts import --db FILE --state DIR [--jobs DIR] [--log FILE]
```

It reads `DIR/scheduler.json` (decoded as `Scheduler.restore` does), `DIR/lines/*.jsonl` and `*.end.json`, and, with
`--jobs`, each `<server>-jN/` (`job.json`'s argv and cpus, `status.json`'s start, `end.json`, and `usage.json` when
there is one). It writes everything with `INSERT OR IGNORE`, so a second import of the same state adds only what is
new.

What the past lacks:
- **`job_blocks`:** one row per job from `lastBlock`, with `at = NULL`;
- **CPU, memory, samples:** none;
- **`host_samples`:** none, since the dashboard's load history is in memory only.

The importer runs anywhere the files are. For this ticket's analysis it runs on uu from the worktree against the copy
in `~/ctk-uu/gate-history/`, writing a database there, without touching the server.

### 5.6 Reading: `npm run gate -- db`

```text
npm run gate -- db "SELECT …" [--json]     a read-only query on the server's database, its rows as a table (at most 10,000)
npm run gate -- db report [--since 24h] [--host uu] [--md FILE]
                                           the canned reports (§9's tables): waits by reason, reserved against used
                                           cores by hour, families by cost and use, the longest waits and why,
                                           estimates against actual run times, timed runs and what waited for them
npm run gate -- db pull [FILE]             a consistent copy (VACUUM INTO on the server, then copied over ssh), for
                                           sqlite3, Python or Datasette on the laptop
npm run gate -- db schema                  the tables and views
```

`db` and `db report` go through the server's socket as a new op, `{"op":"db","sql":…}`. It runs on a separate
read-only connection (`DatabaseSync(path, { readOnly: true })`), so nothing a client sends can write. `db pull` asks
the server for `{"op":"db-snapshot"}`, which writes `state/gate.snapshot.db`, and copies it with the deployment's ssh.

### 5.7 Size and cost

From the first 1.5 days: about 1,400 jobs and 130,000 item lines (the import of 2026-12-08: a 15 MB file). With samples
every second over about 1,900 job-minutes, about 114,000 sample rows. A week is a few million rows, a few hundred MB. Nothing is
pruned. If size matters later, the per-item rows of old jobs are the ones to drop, keeping their counts on `jobs`.

Writes happen on the server's event loop, in about one transaction a second. A burst of item lines (torture: 1,600
items in a minute) is about 30 inserts a second, each tens of microseconds.

### 5.8 Alternatives considered

- **An append-only JSONL event log** instead of SQLite. It is simpler to write, but every question becomes a script
  over files; the user asked for SQLite, and SQL views keep the measures defined in one place.
- **Measuring in `job.ts`** with `/proc/self/stat`'s `cutime` after the runner exits. That is exact for the runner's
  tree, but `job.ts` runs from the tree under test, so only trees made after this lands would report; and it gives no
  time series. It is a possible later addition for an exact total.
- **cgroups per job** (`systemd-run --user --scope`). They give exact CPU, memory and I/O, but need a user systemd
  instance that allows delegation on both hosts, and change how jobs are started and stopped; too much for a record.
- **Host-wide metrics** (sar, node-exporter). They need root, and give totals, not jobs.
- **Writing from the scheduler** (hooks in `scheduler.ts`). It would keep the record exact to the millisecond, but needs
  hooks in a dozen places, and the scheduler is a pure state machine shared with the simulator; syncing from its state
  in the driver needs none.

## 6. Tests

All in `tools/gate/test/db.test.ts` unless noted.

- **Schema and migration:** a new file gets `user_version` 1 and every table and view; an older file migrates; a newer
  file is refused without breaking the server (it records nothing).
- **Live recording through a `Remote` with a fake executor** (as `dash.test.ts` does). The test submits two requests
  sharing a job, sends items, a usage event and an end with usage, ends the requests, cancels a third; then asserts:
  - the rows of `requests`, `demands`, `jobs`, `job_requests`, `items` and `job_samples`;
  - `job_times` (waits, run, used cores);
  - one `job_blocks` row per real change of reason, none for a changed number.
- **Backfill equals live:** the state that run left is imported into a fresh file; `jobs`, `requests` and `items` agree
  with the live file, except for what the past cannot have (samples, block history).
- **Idempotence:** a second import adds no rows.
- **Isolation:** a recorder whose file becomes unwritable logs once and stops; the requests still end with their
  verdicts.
- **The sampler.** `usage.ts`'s parsing of a stat line whose command holds spaces and parentheses, its sum over a
  synthetic tree, and its monotonic CPU (`test/db.test.ts`). On Linux, a real executor runs a job of twenty 120-ms busy
  loops: the database has its CPU (≥ 1 s), memory, processes and samples, and `usage.json` agrees
  (`test/remote.test.ts`).
- **The CLI:** `db` formats rows; refuses a statement that writes (the read-only connection's error); `db report`
  renders the reports of a fixture database.

## 7. Implementation plan

1. `src/db.ts`: schema, open and migrate, row builders, `Recorder`, the read-only query and the snapshot; the `import`
   entry point (`src/db-import.ts`). Tests: schema, backfill, idempotence.
2. `src/remote.ts`: the recorder at its five points, `RemoteOptions.db`, the server's `--db` and `--no-db`, and the
   `db` and `db-snapshot` ops (`src/server.ts`). Tests: live recording, isolation.
3. `src/hostd.ts`: the sampler, the `usage` event, `usage` on the end, `usage.json`. Tests: the sampler.
4. `src/cli.ts`: `db`, `db report`, `db pull`, `db schema`. Tests: the CLI.
5. Documentation:
   - `docs/db.md`: the schema, the views, example queries, what each column means and where it comes from;
   - `docs/cli.md`: the `db` commands;
   - the user guide's operations chapter: a paragraph;
   - `README.md`: one line.
6. **The analysis (§9), from a backfill of the copy on uu.** It needs no deployment.
7. **The deployment, with the user's agreement.** This changes gate code, so `pr` needs the server redeployed from the
   branch (`server down`, `server up`), and that is the user's call. It goes only when `status --all` shows no active
   request of another agent. From then on, live data, CPU included, accrues; §9's CPU questions are answered from the
   first day of it.

The gates: the gate's own tests (`npm test` in tools/gate, both in `test`); `checkpoint` and `pr` as for any
tools/gate change. Speed is not at stake, except the server's own: the recorder's time per save is logged at the
server's start and in `db report`.

## 8. Risks

| risk | what to do |
|---|---|
| the recorder slows the server's event loop | batched transactions; the time per save in the log; `--no-db` turns it off |
| the database grows without bound | measured in `db report`; per-item rows are the ones to drop first |
| `node:sqlite` changes (it is still marked as in development in Node 24) | the code uses only `DatabaseSync`, `exec`, `prepare`, `run`, `all`, `get`: the stable core |
| a job's CPU is undercounted (re-parented processes, the last second) | documented in docs/db.md; the order of magnitude, not the last per cent, is what the questions need |
| a bling job's samples cost bling CPU | passes only while jobs run; bling has 20 cores and runs at most 4 jobs |

## 9. The analysis

Filled in when the backfill has run: the numbers behind CTK-036's facts, and the questions of §2.
