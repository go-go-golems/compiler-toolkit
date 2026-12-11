---
Title: Diary
Ticket: CTK-044
Status: active
Topics:
    - gate
    - scheduler
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "CTK-044's diary: gate throughput (--arch narrows, kept cores lent, elastic growth, CPU pressure on the gate's CPUs)"
LastUpdated: 2026-12-11T18:00:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — the request, the reading, the evidence (2026-12-11)

### The request

From the coordinator's brief (the user's words quoted verbatim there):

> The user, 2026-12-11, asked "what is taking time right now, how could we speed it up do you think?". I found the
> following, proposed fixes, and the user answered "cancel and repace and use the new gate. drop bisect entirely. do 2.
> 3. 4." Items 2–4 are this ticket.
> - **(2) `--arch x64` doesn't narrow a verdict event.** Agents asked for x64-only narrowed checkpoints, but every suite
>   with an arm64 host also ran on bling. Example: CTK-JS-018 Track 1's r4068 ran test/apps/js on bling for 37 min.
>   Several agents reported it ("`--arch` does not narrow a verdict event"). Make `--arch` narrow `test` and
>   `checkpoint` the way `--suites` does, recorded in the verdict ("narrowed to x64"). Decide whether `pr` and
>   `integrate` refuse it. They are the full verdicts; I recommend refusing, as `--also` is refused there.
> - **(3) A nearly finished request waits behind reserved and idle cores.** r4084 (CTK-JS-018 Track 2's checkpoint)
>   waited 13.4 min for 4 cores on uu while uu "may use 8 of 16 cores (timing holds 8)" had only 4 charged. `explain`
>   said: "waiting for 4 cores on uu (and 2 kept for test work)". Also, elastic jobs (test/apps/js: "4–16 workers, 4
>   now") can't grow while anything waits, so the slowest part of every checkpoint runs at its least: 23 min on uu, 37
>   min on bling. Design how a request's last jobs (its critical path) get priority:
>   - they may use the cores kept for test work when nothing else is ready to use them;
>   - an elastic job that is its request's last running job may grow, using cores no waiting job can start on.
>   Keep fairness between requests (CTK-040/041's rules). Measure with the gate's job database (`npm run gate -- db …`,
>   docs/db.md): how much core time was idle while jobs waited, over the last day, before and after (replay/simulation
>   if the gate has one: `tools/gate/sim/`).
> - **(4) CPU pressure on bling comes from the gate's own job.** I checked: bling showed "CPU pressure 46 %; overcommit
>   paused by CPU pressure", while the only processes using CPU were one test/apps/js job's 4 workers (node), each with
>   an `strace -ff --seccomp-bpf -e trace=%file` tracer and node children, pinned to the job's 4 cores. Load was about 7
>   of 20 CPUs. So the pressure that pauses overcommit is the job's own oversubscription of its cpuset, and the gate
>   holds itself back. Fix how pressure is read (e.g. per cgroup/cpuset of the gate's jobs vs the rest, or pressure
>   outside the job's own cores, or the job's runnable count against its grant). Also measure what the `strace` file
>   tracing costs on a heavy test file, and decide whether it should run on every test or only when needed.

Rules from the brief: break compatibility where it makes the design cleaner, list every break; minimal test burden:
the gate's own tests, and a checkpoint narrowed to `--suites test/tools/gate,typecheck/tools/gate` (x86-64 only once
(2) works). Worktree `compiler-toolkit-wt/gate-044`, branch `ctk-044/gate-throughput` from origin/main 7238e1e.

### Reading

AGENTS.md; tools/gate/docs/scheduler.md, db.md; tools/uu/README.md; .gate.d/01-hosts.ts, 90-events.ts; src/plan.ts
(all), src/cli.ts (submitEvent, submitPlanned), src/scheduler.ts (hosts, predict, extrasAllowed, resize, headroom,
schedule, tryStart, preempt), src/policy.ts, src/remote.ts (start: `float`, follow), src/hostd.ts (sample, resize),
src/usage.ts (HostCpu, readHostSignals), lock.ts (Cores), enforce.ts (traceArgv), job.ts (batches' `most`),
test/elastic.test.ts, test/sched-helpers.ts; CTK-040's design §3.5 (jobs float); CTK-043's ticket layout.

### The gate when I started (17:20 local)

`npm run gate -- status --all` and `hosts` (excerpt):

```text
SUPERSEDED by r4089 after 16.7 min  checkpoint ctk-js-018/track-2 on 29b0b0ee9f0acf59 (r4084)
  31 items run, 254 already proven, 174 not run (superseded); about 27.0 min of job time not spent
  j4069 test/apps/js @x64, 174 items, 4 cores, 4–16 workers, 4 now (batches of 1), 1597 s, for js-018t1
  j4082 bench/timed @x64, 1 items, timing slot 11, 0 cores, 459 s, for js-018t1
  j4017 bench/timed @x64, 1 items, timing slot 15, 0 cores, 458 s, for js-017i
  j4096 stress/js-gc @x64, 30 items, 2 cores, 2–30 workers, 2 now (batches of 1), 30 s, for js-018t2
bling (arm64): up, executor connected; may use 10 of 10 cores, 4.4 charged; load 8.27 7.37 7.96 of 20 CPUs, sampled 2 s ago; CPU pressure 57 %; 79.6 of 121.7 GiB free; overcommit paused by CPU pressure
  j4088 test/apps/js @arm64, 65 items, 4 cores, 4–16 workers, 4 now (batches of 1) (charged 4.4), 46 s, for js-018t1
```

bling, again: one job, 4 workers, pressure 57 %, paused.

### Ticket

```text
$ docmgr ticket create --ticket CTK-044 --title "Gate throughput: --arch narrows a verdict, a request's last jobs take idle and kept cores, CPU pressure outside the job's own cores" --topics gate,scheduler
created CTK-044 at ttmp/2026/12/11/CTK-044--gate-throughput-…
$ docmgr doc add --ticket CTK-044 --doc-type log --title "Diary"
$ docmgr doc add --ticket CTK-044 --doc-type design-doc --title "Gate throughput design"
```

### The evidence: the job database

`npm run gate -- db pull /tmp/…/scratchpad/db/before.db` → "70.7 MiB, a copy of the server's database".

The measure, `scripts/01-idle-while-waiting.ts` (node:sqlite on the copy): per 10-s host sample, capacity = cores, less
the last "may use N" limit in the server's log, less 4 per running bench/timed job on uu; idle = capacity − charged;
summed over the samples in which a job of the host's arch waited with a `cores` reason (block_spans).

```text
$ node scripts/01-idle-while-waiting.ts before.db --since 24
window 2026-12-10 22:22 .. 2026-12-11 22:22 UTC (24.0 h)
uu: 5.36 of 23.98 h with a job waiting for cores (66.41 job-hours of waiting); idle (uncharged) capacity meanwhile 12.57 core-hours, of which 12.41 when the smallest waiting job's own need fit (0 with the cores kept for test work); idle hardware 16.9 core-hours; 5.36 h in which a wait named the cores kept for test work
bling: 1.38 of 21.85 h with a job waiting for cores (6.98 job-hours of waiting); idle (uncharged) capacity meanwhile 2.1 core-hours, of which 1.07 when the smallest waiting job's own need fit (0.03 with the cores kept for test work); idle hardware 3.56 core-hours; 1.36 h in which a wait named the cores kept for test work
```

So on uu all of the idle-while-waiting capacity was the kept cores' doing.

r4084's jobs (`job_requests` ⋈ `jobs`):

```text
j4085|test/apps/js|x64||4|||||16.716||waiting for 4 cores on uu (and 2 kept for test work); the jobs holding them have run past their estimates
j4086|typecheck/apps/js|x64|uu|1|1|1.0||11.91|11.95|11.91|waiting for 1 cores on uu (and 2 kept for test work), free in about 66 s
j4087|stress/js-gc|x64|uu|2|2|2.0|2|3.3e-05|11.91|3.3e-05|
```

j4085's block spans: 9.6 min "uu keeps to 8 cores of other work beside the timed j4011 (6 in use)" (two timed items
held 8 cores), then 4.8 min "waiting for 4 cores on uu (and 2 kept for test work)"; uu's samples meanwhile: charged 6
then 4 of 16 (8 held).

Requests over the day by event: checkpoint 20 (9 jobs on average), integrate 1 (89), test 2 (9), timing 86 (2). Kept-core
waits (`why LIKE '%kept for test work%'`) by event: checkpoint x64 43.1 job-hours over 15 requests, integrate x64 22.3,
checkpoint arm64 4.1, integrate arm64 2.6. By whether the waiting job was its request's last queued job: x64 0.51 of 65
job-hours; 1-2 other queued 1.42; 3+ others 63.5. By whether it was its request's longest queued job: x64 5.7 of 65.
These decided the design's lending rule (§4.1): lending only to a request's last job, or only to its longest, would
have recovered little.

bling's last samples: busy_gate 4.0 of 10, cpu_some 0.55-0.57, one job running, charged 4.4: the job's own processes.

### Findings in the code

- `headroom()` keeps `floor(0.17 × cores)` from every job of a rank worse than `test` (forRankAtMost 1), unless it is
  preemptible at fill ranks; `windowMs: 0` means always.
- `resize()`: any waiting job on the host stops growth; one blocked for cores or memory makes every elastic job give
  its extras back "until the waiting job fits", even when it never fits.
- `remote.ts start`: `float = overcommit && !shared`: bling's jobs are pinned (`taskset -c` of `Cores.take(width)`),
  and `job.ts` caps a batched job at `cpuCount(j.cpus)` batches: on bling an elastic job could never exceed its start.
- `usage.ts readHostSignals`: `/proc/pressure/cpu` `some avg10`, the whole host.
- Both hosts have `/proc/schedstat` (bling: version 17, kernel 7.0.0-1019-nvidia; uu: version 15, 6.5.0-41), whose
  per-CPU eighth field is run-queue wait in ns.

### The strace measurement, started

`scripts/02-strace-cost.sh` on uu (copy of gated's tree a45705e83e70023c to ~/ctk-uu/ctk044-strace, apps/js
`test/interp.test.ts` checks-on, 3 rounds plain and traced interleaved, pinned by the env file to CPUs 0-7,16-23),
running in the background.
