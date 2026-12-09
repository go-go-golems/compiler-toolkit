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
                       allotted INTEGER /*the cores gated's running jobs were given*/, running INTEGER,
                       busy REAL, busy_gate REAL, gate_cpus INTEGER, slots INTEGER /*§5.4b: /proc/stat*/);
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

### 5.4b The hosts' CPU: given against busy (added after the first analysis)

The per-job samples say what each job's process tree used. They do not say:
- what the host's gate CPUs did in all, including processes that escaped a job's tree and the executor itself;
- how busy the CPUs were outside the gate.

The user's question after the first analysis was exactly this, put as "the cores were handed out but the actual cpu was
apparently idle: do you record real core utilization?" The load average, the only host figure recorded until then, is
not utilization: it counts runnable and uninterruptible tasks, not busy CPUs.

So with each 10-second load sample, the executor also reads `/proc/stat`. Per CPU:
- `busy = user + nice + system + irq + softirq + steal` (guest time is already inside user);
- `total = busy + idle + iowait`.

From the change since the last sample it reports:
- `busy`: the host's busy hardware threads, summed over all CPUs: the average number of CPUs kept busy over the
  10 s;
- `busyGate`: the same over the gate's CPUs (the union of the host's `cores` lists: on uu 0–11 and 16–27, 24 threads
  in 12 slots);
- `gateCpus`, `slots`: the size of those sets, so that a reader can turn both into percentages.

`host_samples` gains `busy`, `busy_gate`, `gate_cpus` and `slots`. A report compares, hour by hour:
- the slots the scheduler had given (`allotted / slots`);
- the gate's CPUs actually busy (`busy_gate / gate_cpus`).

The gap between the two is reserved but idle capacity. The sum of the running jobs' `used_cores` against `busy_gate`
says how much of the busy time the jobs account for.

On uu a slot is two hardware threads (a core and its SMT sibling). A job that runs one thread on its slot keeps it
50 % "busy" in hardware threads, though the core is mostly in use: SMT siblings share one core's execution units. The
reports show both the threads and the slots, and say so.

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

### 9.1 Source and method

The numbers below come from an import of the copy of gated's state taken on uu at 2026-12-08 21:23 UTC
(`~/ctk-uu/gate-history/20261208T2123Z/`: `state/`, `state.phase4-20261207/`, `jobs/`):

```text
node tools/gate/src/db.ts import --db gate.db --state state.phase4-20261207 --state state --jobs jobs
  state.phase4-20261207: server fd8d59, 1993 rows in 0.0 s
  state: server 0cfb9f, 136855 rows in 1.3 s          (88 requests, 1,411 jobs, 130,686 items; a 15 MB file)
python3 -I scripts/01-analysis.py gate.db              (its output: scripts/01-analysis.out.md)
```

Server 0cfb9f ran 1,178 jobs from 2026-12-08 01:00 to 21:22 UTC. Every figure is a query over recorded times, slots
and item lines; none is estimated.

A note on units: a **slot** is what the scheduler counts as a core. On uu it is a physical core with its SMT sibling,
for example CPUs `0,16` (`.gate.d/01-hosts.ts`), so a job given 2 slots may run 4 hardware threads. On bling a slot is
one CPU.

The import has no CPU figures, and no block history beyond each job's last reason. Those accrue only once the server
records live (§9.5).

### 9.2 CTK-036's placeholders

| placeholder (CTK-036 §6–7, §21) | value | from |
|---|---|---|
| `R1454_END` | 21:14:58 UTC | `requests.finished_at` |
| `R1454_TOOK`, `R1454_HELD` | 56.8 min (submitted 20:18:12) | the same |
| `R1454_VERDICT` | FAIL, **not** for the expected reason. The one failed cell was `micropython/micropython ours: trap: wasm trap: unreachable`, a real bug: tools/bench built clang's MicroPython without the manifest's `-fgc-roots=gc_collect`, so its collector freed live objects. Fixed on `ctk-032/eh` in b9110ee (CTK-032). r1379's FAIL, on main, was the expected one (`malformed section id`) | the job's log, `bench.ts check` |
| `J1456_BUILD` | 20:38:12 → 20:44:08 (5.9 min) | `#gate in …` and timed.sh's `before:` (15:44:08 −05:00) |
| `J1456_REBUILD` | 20:44:08 → 20:50:12 (6.1 min) | the results' `started` |
| `J1456_ROUNDS` | 5 rounds of 296.7–297.7 s, 20:50:12 → 21:14:58 (24.8 min) | the results' rounds |
| `J1456_END`, `J1456_HOW` | 21:14:58; exit 1 after 2,206.3 s (the cell above) | `end.json`, timed.sh's `after:` |
| `BUILD_TOTAL` | 6.2 + 6.0 + 6.4 + 5.9 = 24.5 min of single-threaded build holding `timing` | the four jobs' build phases |
| `J1456_USE` | 0.0 of 441.3 gate core-minutes (0 %) | other uu jobs' slots × overlap |
| `IDLE_TOTAL` | 1,280 of 1,360 gate core-minutes not given to any job during j1380, j1420, j1455 and j1456 | the same, summed |
| `ACTUAL_J1456` | 36.8 min, against "about 11.2 min left" at its start | `jobs` |
| `TODAY_HELD` | 56.5 + 56.8 = 113.3 min | r1379, r1454 |
| `FIRST_TO_BOTH` | 129.8 min (19:05:12 → 21:14:58) | r1379 submitted, r1454 ended |

CTK-036's own measured values check out against the database: j1380 used 64.5 of 240.1 gate core-minutes beside it,
j1420 14.9 of 438.1, j1455 0.0 of 240.0; r1407's torture job waited 39.7 min and delayed the verdict 32.0 min.

### 9.3 What the record shows beyond CTK-036

1. **Requests wait in the queue, not on their work.**

   | event | requests | mean latency | the last job's mean wait | the last job's mean run |
   |---|---|---|---|---|
   | checkpoint | 16 | 22.3 min | 19.4 min | 3.7 min |
   | pr | 19 | 9.7 min | 8.0 min | 1.7 min |
   | test | 28 | 3.1 min | 0.7 min | 2.3 min |

   On uu, jobs spent 9,138 minutes queued for 1,687 minutes of running (bling: 450 for 251).

2. **While jobs queued for uu, its slots were booked; most of the free ones were held for `test`.** In the 375 minutes in
   which jobs were queued for uu:
   - 10–12 of its 12 slots were given out for 291 minutes;
   - 76 % of its slot-minutes were given out in all;
   - the commonest state, 10 given for 259 minutes, is the headroom policy
     (`headroom: {share: 0.17, forRankAtMost: 1}`). Jobs waiting in it say "waiting for 2 cores on uu (and 2 kept for
     test work)": two slots stay free for `test` requests while checkpoint and pr jobs wait (pr 4,338 and checkpoint
     3,331 of the waiting job-minutes in that state, test 19);
   - in 36 of the 43 minutes in which a timed run held uu and jobs waited, at most 3 slots were given out (the
     memory-heavy and quiet rules).

   The hourly averages of given slots (`db report`'s last table: 1.5–9.8 on uu) look low because the queues come in
   bursts: eight agents' checkpoints at once (the CTK-031 experiment) fill uu for an hour, then it idles.

3. **The memory-heavy rule's cost, measured.** In two timed runs it held back 13 jobs for 59 queue-minutes (3 minutes of
   their work):
   - r1407's torture job waited 39.7 min for a 1.9-min run, which put its request's verdict 32.0 min late;
   - during j1380, twelve test jobs waited 1.5–1.9 min each under the cap of other work beside a timed run.

   Any timed run that overlaps a checkpoint repeats this. CTK-036's D6 (recalibrate, then relax) is supported by the
   data.

4. **Inside a job, the item times account for about one item at a time.** For a suite whose runner times its items, the
   sum of item times over the job's own run time is about 1 when it runs one item at a time throughout, and about the
   slots it was given when it keeps them busy:

   | family (uu unless noted) | slots | jobs | run min | item time / own time |
   |---|---|---|---|---|
   | spec/native | 2 | 37 | 45 | 1.0 |
   | spec/native (bling) | 2 | 43 | 54 | 1.0 |
   | bench | 2 | 43 | 79 | 0.8 |
   | corpus/c-testsuite | 2 | 28 | 30 | 1.1 |
   | realworld/xz, realworld-rt/xz | 2 | 22, 16 | 96, 101 | 0.5 |
   | libc-test | 1 | 22 | 55 | 0.4 |
   | corpus/torture | 4 | 29 | 63 | 2.1 |
   | realworld/micropython, -rt | 2 | 22, 16 | 104, 71 | 13.6, 17.4 (many items at once, inside its 2 slots) |

   (Suites run whole report one item; zstd and sqlite time only part of an item, 0.0–0.1. Both are left out.)

   If CPU follows item time, most suites keep one of the 2–4 hardware threads they hold busy, which is the user's
   observation, and their `jobs:` could be smaller, letting uu run twice the jobs at once. This is not proven: item
   time is not CPU, and a runner's work outside its items (startup, compiling a module before the items) does not
   count. The CPU samples will settle it (§9.5).

5. **Preparing jobs costs nothing that matters.** The run minus the job's own work (its tree, node_modules, the
   enforcement copy) is 7 of 1,909 job-minutes (0.4 %). The largest is MicroPython's at 2.8 s a job.

6. **The estimates are off by factors, for every kind of job, not only timed runs.** Run time over estimate:

   | family | jobs | run / estimate |
   |---|---|---|
   | realworld-rt/sqlite | 9 | 4.3 |
   | bench/timed | 5 | 3.8 |
   | realworld/sqlite | 23 | 3.1 |
   | spec/native-checked (bling) | 25 | 2.0 |
   | spec/native | 41, 48 | 1.9 |
   | realworld/xz | 25 | 0.4 |
   | test/apps/workbench | 23 | 0.4 |

   The scheduler's reservations, its backfilling and every forecast use them. CTK-036's F4 is a general problem, not
   one of timing.

### 9.4 What this changes in CTK-036

- **Confirmed:**
  - F1–F3: the build inside the timed job, the second build, and the job counted as one item;
  - F8's cost;
  - the placeholders (§9.2).
- **Corrected:** r1454's FAIL was a real bug, not the expected failure, which is what CTK-036 assumed of r1379.
  F10's point stands: a measurement's FAIL conflates the two, which is why nobody looked.
- **Generalized:** F4 (§9.3 item 6) applies beyond timed runs.
- **Added:** the headroom's share of the queue (§9.3 item 2) and the single-item-at-a-time pattern (§9.3 item 4). Both
  cost more checkpoint latency than timed runs do, and both are configuration, not code.

### 9.5 What needs the live record

Three questions need the server to record live:
- CPU used against slots given, per family (item 4);
- how a wait splits between reasons (block history);
- host load against slots given.

Recording live needs the server redeployed from this branch, which is the user's decision. After a day of ordinary
work, `npm run gate -- db report --since 24h` answers all three; this section will be extended with that day's numbers.

### 9.6 The live record's first answer: the cores given are a third used

The server has recorded live since its redeployment from this branch at 2026-12-08 22:00 UTC. The figures come from
`db pull` and `scripts/02-utilization.py` (output: `scripts/02-utilization.out.md`). They cover the first 25 minutes,
in which two `pr` gates ran on uu: r1465 (`ctk-032/eh`, 4,232 items run) and r1502 (this branch). That is 43 jobs on
uu, every one sampled, across 34 families (bling ran three more jobs, of the spec suites).

- **The jobs used 34 % of the hardware threads they were given.**
  - uu's jobs held 206.9 slot-minutes, which is 413.7 thread-minutes, since a slot on uu is a core and its SMT
    sibling. Their process trees used 138.6 CPU-minutes.
  - Per job, that is 0.67 threads per slot.
  - In cores, not threads: a slot is in use when either of its threads runs, and that share cannot exceed the sum of
    the two threads' busy shares. So the slots given were in use at most 67 % of the time, and packing jobs by their
    use can run about 1.5 times as many at once by cores, not 3 times; what the second hardware thread of each core
    adds on top was not measured.
- **Every family behaves the same.**
  - Jobs given 2 slots (4 threads) used 1.2–1.7 threads on average: realworld and realworld-rt (xz, zstd, MicroPython,
    sqlite, lua, quickjs, doom, …), c-testsuite, spec/native and workbench; the gate's own tests used 1.89.
  - The torture corpus, given 4 slots (8 threads), used 1.75 (22 %).
  - Jobs given 1 slot used 1.2–1.3 threads (59–64 %).

  That is one Node main thread plus V8's helper threads (compilation, GC). For the long real-world jobs the time is
  not even in their items: the items' summed time is 6 % of realworld/zstd's run time (11–12 min), 10–18 % of xz's
  and 2 % of sqlite's, so most of such a job runs outside its tests, by all appearances building the program, on about
  one thread. Those jobs set the floor of a `pr` however the jobs are packed; compiling in parallel up to `--jobs`
  would lower it. MicroPython is the exception that is not understood yet: its items' times sum to 7.6–8.3 times its
  run time at 1.3 threads used.
- **The host agrees, and nothing else used the gate's CPUs.**
  - In each 10-minute window, the scheduler had 62–83 % of uu's slots given out, and `/proc/stat` saw 24–29 % of the
    gate's 24 threads busy.
  - The jobs' sampled CPU accounts for 97 % of that busy time (137.9 of 142.5 thread-minutes). No escaped processes
    and no executor overhead worth mentioning.
  - Outside the gate's CPUs, uu was idle (`busy − busy_gate` ≈ 0).
- **Memory is what bounds more concurrency.** The peak resident memory of a job's tree (an upper bound: shared pages
  count per process):
  - 2.4–3.3 GiB for the real-world suites (zstd 3.2, MicroPython 3.3, sqlite 3.2, xz 2.4–2.7);
  - 1.7 GiB for torture;
  - 0.2–1.0 GiB for the spec suites and the gate's tests.

  uu has 62 GiB. Twelve real-world jobs at once peak at about 40 GiB; twenty-four would not fit.

**What follows**, for a decision, not done here:
- **Give single-threaded suites one slot.** Their `jobs:` in `.gate.d/` goes from 2 to 1. uu then runs up to twice
  the jobs at once, which attacks the queueing of §9.3 item 1. The memory-heavy ones need a cap, through the existing
  `memoryHeavy` or a per-host memory budget.
- **Or make the long runners parallel inside a job.** The realworld runner already has a pool (`apps/c/realworld/run.ts`
  `pool`), but these jobs keep about one thread busy. A long job's wall time is a request's critical path, so this
  shortens requests, not only the queue.
- **Either way, the database measures the result.** Re-run `02-utilization.py`; `db report`'s "Slots given against
  CPUs busy" table shows the gap closing.
