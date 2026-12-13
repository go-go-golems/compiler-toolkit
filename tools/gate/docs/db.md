# The job database

gated keeps a record of everything it runs in a SQLite file beside its state: `state/gate.db` (on uu
`~/ctk-uu/gated/state/gate.db`). The record holds:
- every request, its demands, and every job and attempt;
- every change of a waiting job's reason;
- every item's outcome, and every job's end;
- each host's load samples;
- for each job, the CPU time and memory of its process tree, sampled every second on its host.

The scheduler never reads it. It answers questions asked afterwards: why a request took as long as it did, whether the
cores a job is given are used, what a scheduling rule costs. `scheduler.json` cannot answer them: it prunes a job two
days after it ends, keeps only the last reason a job waited, and never knew CPU or memory.

This page describes:
- how to read the database: `db`, `db report`, `db pull`;
- where each table and column comes from;
- what the measurements can and cannot say;
- how the past is imported.

The design, with the alternatives considered, is CTK-037's design doc
(`ttmp/2026/12/08/CTK-037--…/design-doc/01-the-gate-s-job-database-design-and-implementation-guide.md`).

## Reading it

```text
npm run gate -- db "SELECT family, count(*) FROM jobs GROUP BY family"     a query, through the server, read-only
npm run gate -- db report --since 24h                                     the canned reports
npm run gate -- db report --since 7d --md report.md                       … as Markdown
npm run gate -- db pull gate.db                                           a copy of the whole file, here
npm run gate -- db schema                                                 the tables and views
npm run gate -- db report --file gate.db                                  any of these on a local file, no server
```

A query goes to the server as the `db` op and runs on a separate read-only connection, so a statement that writes
fails. At most 10,000 rows come back. `db pull` asks the server for a consistent copy (`VACUUM INTO`, written as
`state/gate.snapshot.db`) and copies it over the deployment's ssh. The copy opens with `sqlite3`, Python's `sqlite3`
module, Datasette or `node:sqlite`.

The reports, in `src/db-cli.ts` `REPORTS`, are plain SQL over the views below:

| report | answers |
|---|---|
| Requests by event | how long each event's requests took from submission to end, items from evidence and run |
| Where job time went, by host | minutes waiting and running, core-minutes given, CPU used, and their ratio |
| Waits by reason | queue time by the reason each job last waited for |
| Waits by recorded reason span | queue time split between reasons, from the block history (live recording only) |
| Families by cost | per family: run and wait minutes, cores given and used, peak memory, run time against the estimate |
| The longest waits | the jobs that waited longest, for which request, and why |
| The longest requests | the requests that took longest, and whether the job that ended last was waiting or running |
| Timed runs | the jobs that held `timing`, how they ended, and the jobs whose last wait was for them |
| Slots given against CPUs busy, by hour | per host and hour: the share of the gate's slots given to jobs, and the share of its hardware threads `/proc/stat` says were busy; the gap is capacity reserved but idle |
| Given and used cores by hour | per host and hour: slots given, the CPU its sampled jobs used, load average |

## The tables

Times are milliseconds since the epoch, durations milliseconds, memory KiB. Every key starts with `server`, the
server's id (the prefix of its job directories, `0cfb9f`), because request and job ids start again with each new state.

| table | one row per | written |
|---|---|---|
| `servers` | server state recorded; `source` is `live`, or the path it was imported from | at the server's start, at an import |
| `requests` | request: requester, task, event, tree, source (head, branch, worktree, dirty), submission, times (`submitted_at`, `first_start_at`, `finished_at`), `state`, `verdict`, items (total, from evidence `items_cached`, from others' jobs `items_shared`, run for it `items_run`) | at every save in which it changed |
| `judgments` | original submitted suite verdict, keyed by `server, request` | when a live request reaches done and its rules are available |
| `demands` | demand of a request (`idx`): family, variant, arch, suite, strength, items, cores, the estimate (`fixed_ms`, `per_item_ms`), timeout, `memory_heavy`, needs | when the request is first seen |
| `jobs` | job (each attempt is a job of its own: `attempt`, `confirm_of`, `replaced_by`); the columns below | at every save in which it changed, and at its end |
| `job_requests` | request (and demand) a job's items went to: a job shared by several requests has several rows | with the job |
| `job_blocks` | change of a queued job's waiting reason: `at`, `kind` (`cores`, `resource`, `host`, `budget`, `slot`, `quiet`, `none`), `why` (the scheduler's text). A change of a number in the text ("free in about 79 s" → "61 s") is not a change | at every save while it is queued; `at` is NULL for an imported job (only its last reason is known) |
| `job_samples` | sample of a running job's process tree: `cpu_ms` (cumulative), `rss_kb`, `procs` | from the host's `usage` events (every 10 s) and its end |
| `items` | item outcome: `outcome`, `ms`, `passed`, `failed`, `skipped`, `at` (when it arrived; NULL when imported) | as each line arrives |
| `host_samples` | sample of a host (every 10 s): `load1/5/15`, `nproc`, `allotted` (the slots gated's running jobs were given then), `running` (how many), and from `/proc/stat` since the last sample: `busy` (the host's busy hardware threads, averaged over the 10 s), `busy_gate` (the same over the gate's CPUs), `gate_cpus` and `slots` (the sizes of the gate's CPU set and slot list); `cpu_some` (the host's PSI: the share of the last 10 s some runnable task waited, on any CPU), `mem_avail_kb`, `mem_total_kb`, and `charged` (the cores the running jobs were charged) (schema 2); `cpu_wait` (CTK-044, schema 4: the run-queue wait on the gate's CPUs, from `/proc/schedstat`, the mean over them of each one's share of the interval: what pauses the overcommit) | as it arrives |
| `events` | line of the scheduler's log: `kind` (submit, done, retry, timeout, preempt, supersede, attach, audit, drain, host, …), `text` | at every save |
| `imports` | import: its source, when, how many rows it wrote | at an import |

### `jobs`

| column | from |
|---|---|
| `created_for` | the request the job was made for (`job_requests` has every request it served) |
| `family`, `variant`, `arch`, `suite`, `tree`, `key` | the job's work (`Job`) |
| `items` | how many items it was given |
| `cores` | the cores its demand declared (a suite's `jobs`) |
| `width` | the cores it was given when it started (fewer than `cores` on a host whose capacity fell below them) |
| `held` | the host's core slots it held (JSON), as the driver assigned them |
| `cpus` | the CPU list it ran on (`taskset`): the gate's CPUs of its host when it floats (every host since CTK-044), from its job directory (imported jobs) |
| `needs`, `memory_heavy`, `preemptible` | as declared |
| `est_ms` | the scheduler's estimate: `fixedMs + perItemMs × items` |
| `timeout_ms`, `attempt`, `confirm_of`, `after`, `replaced_by`, `preemptions`, `bad`, `stop_reason` | the scheduler's |
| `state`, `host`, `queued_at`, `started_at`, `ended_at` | the scheduler's, as of the last save |
| `end_kind` | `done`, `stopped` (asked), `lost`, `infra`, `setup` (remote.ts) |
| `exit`, `signal`, `timed_out`, `own_ms`, `error` | the host's end (`end.json`): `own_ms` is the job's own work, without the wait for its tree and node_modules |
| `last_block_kind`, `last_block_why` | the last reason it waited (`Job.lastBlock`) |
| `neighbours` | a timed job's: the other work on its host at its start and end (JSON) |
| `argv` | a command job's command (a timed run's), from its job directory (imported jobs) |
| `cpu_ms`, `peak_rss_kb`, `peak_procs`, `samples` | the host's measurement of its process tree (below); NULL when it was not sampled |
| `cpu_p90` | the 90th percentile of its busy hardware threads over sliding 10-second windows of its samples: its bursts (schema 2, CTK-040; computed for older jobs when a version-1 file opens). NULL with fewer than 5 windows |
| `charge`, `mem_kb` | what the scheduler counted it as on its host, in cores, and the memory it predicted for it (CTK-040; the scheduler's `docs/scheduler.md`) |
| `workers` | an elastic job's largest grant of workers (schema 3, CTK-041); NULL for a fixed job. The scheduler's model divides a job's `cpu_p90` and `peak_rss_kb` by it (by `cores` when NULL) to predict per worker |

### The views

`job_times` is `jobs` with:

| column | definition |
|---|---|
| `wait_ms` | `started_at − queued_at` |
| `run_ms` | `ended_at − started_at` |
| `prep_ms` | `run_ms − own_ms`: preparing its tree, node_modules and enforcement copy |
| `given` | `max(width, cores, 1)`: the core slots it held. A slot is what the host's configuration calls a core: on uu a physical core with its SMT sibling (`0,16`), so `used_cores` can reach twice `given` there; on bling one CPU |
| `used_cores` | `cpu_ms / run_ms`: the cores it kept busy on average |
| `use` | `used_cores / given` |

`block_spans`: each recorded reason with when it began (`from_at`) and ended (`to_at`: the next change, else the job's
start). Wait time by reason is `sum(to_at − from_at)`.

## What the CPU and memory figures are

The host's executor (`src/hostd.ts`) reads `/proc/<pid>/stat` of every process every second while it runs a job
(`src/usage.ts`). A job's figure is the sum over its agent (`job.ts`) and the agent's descendants:

- **`cpu_ms`:** `utime + stime + cutime + cstime`. It is the CPU of the tree's live processes, plus that of the
  children they have reaped: a compiler that ran and exited counts once its parent has waited for it. It includes
  `strace` and the traced runner of an enforced job, and every test process. It misses:
  - what ran after the last sample, at most about a second of the job's processes;
  - a process re-parented to init: a daemon started by a test and never waited for.

  It is kept monotonic.
- **`rss_kb`:** the tree's resident memory at the sample, summed over processes. Shared pages count once per process,
  so it is an upper bound.
- **`procs`:** how many processes the tree had.

A job shorter than about a second may have no sample: its CPU is NULL (unknown), not zero. The executor sends a running
job's new samples every 10 s (`{"ev":"usage"}`). At the job's end it adds the totals and every sample to the end it
sends (`usage`), and writes them to the job's directory as `usage.json`.

The host figures come from `/proc/stat`, read by the executor with each load sample (`HostCpu` in `src/usage.ts`). For
each CPU, `busy` is `user + nice + system + irq + softirq + steal`, and idle is `idle + iowait`. The busy fractions
are summed over the host's CPUs (`busy`) and over the gate's (`busy_gate`: the union of the host's `cores` lists, on uu
all 32 CPUs since CTK-042, timing groups included, which are the gate's while no timed run holds them; CPUs 0–11 and
16–27 before).

They count everything on those CPUs: jobs, processes that escaped a job's tree, the executor, other users. So
`busy_gate` minus the running jobs' `used_cores` is the CPU no job accounts for.

On uu a slot is a core with its SMT sibling. A slot running one thread is 50 % busy in hardware threads, though most of
its core is in use.

## Importing the past

```text
node tools/gate/src/db.ts import --db FILE --state DIR [--state DIR2 …] [--jobs DIR …]
```

This reads a saved state (`scheduler.json`, `lines/`) and, optionally, executors' job directories (`<server>-jN/`:
`job.json`, `end.json`, `usage.json`). It writes everything it finds. It never replaces a row that is already there,
so a second import adds only what is new.

When the server starts on a state it has not recorded live, it imports that state first; so its first deployment fills
the database with whatever the state still holds.

What an import cannot have:
- a job's block history (only its last reason, with `at` NULL);
- the host samples (the dashboard keeps them in memory);
- CPU and memory before the executor sampled them.

## Writing, and failures

Only the server writes, in WAL mode, in one transaction per save (at most once a second) and one per job end. A write
that fails is logged (`db: …` in `server.log`) and skipped. After five failures in a row recording stops until the
server restarts; the gate itself goes on.

A file of a newer schema (`PRAGMA user_version`) is not written. Start the server with `--no-db` to record nothing, or
`--db FILE` for another file. An older one is migrated when it opens: schema 2 (CTK-040) adds the columns marked so
above and computes `cpu_p90` for every job that has samples; schema 3 (CTK-041) adds `jobs.workers`, schema 4 (CTK-044) `host_samples.cpu_wait`.

The server also reads the file once at its start: each family's last five measured jobs per host are what the scheduler
charges (`docs/scheduler.md`, "How much of a host does a job count?"). Without a database every job is charged its
width.

## Examples

```sql
-- the cores given and used, per family, of jobs sampled in the last day
SELECT family, count(*) AS jobs, round(avg(given), 1) AS given, round(avg(used_cores), 2) AS used, round(avg(use) * 100) AS pct
FROM job_times WHERE cpu_ms IS NOT NULL AND started_at > (strftime('%s', 'now') - 86400) * 1000
GROUP BY family ORDER BY sum(run_ms * given) DESC;

-- a job's CPU over time: cores in use between samples
SELECT at, (cpu_ms - lag(cpu_ms) OVER (ORDER BY at)) * 1.0 / (at - lag(at) OVER (ORDER BY at)) AS cores
FROM job_samples WHERE job = 'j1456' ORDER BY at;

-- what the memory-heavy rule cost: queue minutes of jobs that last waited for a timed run
SELECT count(*), round(sum(wait_ms) / 60000.0) FROM job_times WHERE last_block_why LIKE 'memory-heavy%';

-- the scheduler's estimate against the run, by family (the history it learns is per family, not per request)
SELECT family, count(*), round(avg(run_ms * 1.0 / est_ms), 2) AS run_per_est FROM job_times
WHERE est_ms > 0 AND ended_at IS NOT NULL GROUP BY family ORDER BY 3 DESC;
```

## Compare item outcomes and the submitted decision

Schema 5 keeps `requests.verdict` as the scheduler's item verdict. A corpus can have failed items and enough passes to satisfy its suite. The server records that distinction in `judgments.verdict` using the same evaluator as `wait`. A later `wait --as-configured` cannot change it.

```sql
SELECT r.server, r.id, r.state, r.config_hash,
       r.verdict AS item_verdict, j.verdict AS submitted_verdict
FROM requests AS r
LEFT JOIN judgments AS j ON j.server = r.server AND j.request = r.id
ORDER BY r.submitted_at DESC;
```

A NULL submitted verdict means no decision was recorded. This includes historical imports, requests without original rules, cancellations and supersessions. Recording is best effort. The writer adds the table when it opens an older file and leaves past requests alone. `--here` has no recorder.
