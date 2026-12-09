---
Title: 'Elastic jobs: design and implementation guide'
Ticket: CTK-041
Status: active
Topics:
    - gate
    - scheduling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "A suite may declare a range of workers (jobs: to upTo:). The scheduler grants more when a host is idle and nobody waits; a batched suite runs its items in runner processes that job.ts starts while the allowance permits, so the gate grows and shrinks it while it runs, winding down by starting no more batches and, after a timeout, stopping a batch and requeuing what it did not report."
LastUpdated: 2026-12-08T18:41:24.327679663-05:00
WhatFor: ""
WhenToUse: ""
---

# Elastic jobs: design and implementation guide

## 1. The request and the evidence

The user, verbatim, after CTK-040 put overcommit live:

> so r1564 also just seems to use one core, is that expected / is that something the requester could update, and
> also, can we have jobs that say "hey, i want 2, but if you have more free, i can start some more process" and then
> depending on we can kill those when we again need more, or somehow wind them down / let them run out (with a
> timeout or so), so that we can benefit from an empty machine when we have access

and, to the proposal: "yes. and make sure the docs and user guide and all that are up to date".

What the job database shows:
- **uu is often idle.** CTK-037 §9 counts long stretches with no gate job at all, and stretches where a lone `pr` runs
  its last jobs on 2 of 12 slots.
- **The long jobs are serial in a phase the runner owns.** The torture corpus (`apps/c/corpus/gcc-torture.ts`, 1,644
  items) compiles every program in `compileAll`, a synchronous loop on the runner's main thread, and only then runs
  them `--jobs` at a time. Given 4 slots it averaged 1.75 threads. `realworld/zstd` spends 94 % of its 12 minutes outside
  its items, building the program on about one thread.
- **Coarse suites size themselves from the CPUs they see.** r1564's `test/apps/js` ran one test file at a time on bling
  (pinned to 2 CPUs) and up to 23 on uu (floating). That is CTK-040's subject; its fix there is `--test-concurrency
  {jobs}`.

A pool inside each runner that grows and shrinks would only widen the run phase of the corpus runners; the compile
phase stays serial. The design therefore puts the elasticity where every item runner already cooperates: the job
contract. A runner runs exactly the items `GATED_ITEMS` names (user guide §3.1). Several processes of the same runner,
each on a batch of items, are therefore as correct as one process on all of them, and they parallelise every phase.

## 2. Terms

- **Workers**: how many runner processes (for a batched suite) or how much runner parallelism (`{jobs}`, otherwise) a
  job uses at once.
- **Range**: a suite's `jobs:` is its minimum, always granted; its new `upTo:` its maximum. A suite without `upTo` is
  fixed, as today.
- **Grant**: the workers a job has now, between its range's ends. The scheduler sets it.
- **Allowance file**: `DIR/workers` in the job's directory; it holds the grant. The executor rewrites it (atomically)
  when the scheduler changes the grant; `job.ts` reads it.
- **Batch**: a subset of a job's items run by one runner process, with `GATED_ITEMS` naming them and a work directory
  of its own.
- **Extra workers**: the grant above the minimum. Only extras are ever taken back.

## 3. Two kinds of elastic suite

| | sized at start | resized while running |
|---|---|---|
| declared | `upTo` | `upTo` and `batch: N` (items per runner process) |
| for | any runner that takes `{jobs}` (`--jobs {jobs}`, `--test-concurrency={jobs}`), coarse ones included | item runners (the job contract) whose processes can run side by side, each in its own work directory |
| `{jobs}` | the grant at start | 1: a runner process is one worker; parallelism is the number of batches running |
| grows | no | yes: `job.ts` starts more batches when the allowance rises |
| shrinks | no: its extras end with it | yes: no new batch beyond the allowance (wind-down); after 60 s over the allowance, the youngest batch is stopped and its unreported items go back into the queue |

A sized-at-start job holds its extras until it ends, and its charge includes them, so a job that arrives later can
wait behind them. It is therefore granted extras only when its family was measured (unmeasured, it would be charged
its width) and only up to half of what is spare beside its least, which leaves the other half for arrivals. A resized
(batched) job gives its extras back as soon as work waits, and may take all of what is spare.

## 4. The scheduler

### 4.1 Spare capacity

A host's **spare** capacity is its capacity, less the charges of its running jobs, less the headroom kept for `test`
work. Extras are granted only from spare capacity, and only when:

- no job of the host's architecture is queued and ready (anything queued gets the capacity first);
- the host is neither paused by CPU pressure nor quiet for a timed measurement (CTK-040 §3.4, §3.6);
- the memory plan has room for the extras (CTK-040 §3.2, per worker).

### 4.2 Charges per worker

CTK-040 charges a job its family's measured threads at its bursts. An elastic job's use grows with its workers, so the
figure is kept per worker: `cpu_p90 / workers`, with `workers` the largest grant the job had (new column
`jobs.workers`, schema 3). The charge of a job with grant `g` is `g × perWorker` (measured) or `g` cores (unmeasured).
Memory is planned the same way: `peak_rss_kb / workers` per worker. A fixed suite's workers are its `jobs`, so its
figures do not change meaning.

### 4.3 Granting, growing, shrinking

- **At start**, a job with a range is granted its minimum plus as many extras as spare capacity and memory allow, at
  most `upTo`.
- **Growing** (batched jobs only): each scheduling pass, while §4.1's conditions hold, the batched job with the fewest
  extras relative to its range gets one more worker, until spare capacity runs out.
- **Shrinking** (batched jobs only): when a job waits for cores or memory on a host, the scheduler takes extras back
  from that host's batched jobs, one worker at a time, most extras first, until the waiting job fits by both; the
  capacity counts as free at once (CPU is compressible, and the batches running over the allowance end or are stopped
  within §3's 60 s), and the queue is tried again in the same pass. This comes before preemption, which stops whole
  jobs. A host that becomes paused or quiet takes every batched job back to its minimum.

Every change of a grant is an action `{type: 'resize', job, workers}` to the driver, which sends `{op: 'resize'}` to
the executor and records it (`job_blocks`-like rows are not needed: the job row's `workers` and the log suffice).

## 5. The job harness: batches

`job.ts`, for a job whose suite declares `batch`:

```text
queue := the job's items
while queue or running:
  allowance := read DIR/workers (the grant at start if unreadable)
  while running < allowance and queue:
    take n := min(batch, ceil(|queue| / allowance)) items        # one size for the batches started together;
                                                                  # smaller near the end, to finish together
    start the runner with GATED_ITEMS = those, GATED_RESULTS = its own file, {work} = WORK/b<k>, {jobs} = 1
  forward complete lines from every batch's results file to the job's results file (the executor follows that one)
  when a batch ends:
    its items without a line: requeue them if the harness stopped it, otherwise leave them unreported (the job's end
    reports them as today: "did not report")
  if running > allowance for 60 s: stop the youngest batch (its process group), requeue its unreported items
```

The batches run under the same wrapper as a whole job: in the enforced copy of the suite's inputs, traced (one trace
prefix: strace names each file by pid), on the job's CPUs. A batch's results file and log are its own, so lines from
different processes never interleave; its log is appended to the job's when it ends, after a line that says how many
of its items it reported and how it ended. The loop is `batches.ts` (`runBatches`), so it is tested without a job
directory; `job.ts` calls it for a suite with `batch` and more than one item.

## 6. What a requester declares

```ts
g.suite({ name: 'torture', …, jobs: 2, upTo: 12, batch: 40, argv: [ …, '--jobs', '{jobs}', '--work', '{work}', … ] })
```

- `upTo` alone: the runner takes `{jobs}`, nothing else changes.
- `upTo` with `batch`: the runner must run exactly `GATED_ITEMS`, write only into `{work}` (or a temporary directory
  of its own), and be safe beside another process of itself on the same host. The corpus runners and the libc test
  runner already do. The spec suites could too (`--work {work}`), but take about 0.6 minutes each and are left as they
  are; the real-world runner builds a program per process and gains nothing from batches.
- Batch sizes come from the runners' start-up, measured on the laptop (a sizing figure, not a timing): the torture
  runner takes 2.1 s for one program and 3.3 s for forty (about 2 s to start, 30 ms a program, compile and native run),
  so the torture corpus uses batches of 100 (17 processes for 1,644 programs) and c-testsuite of 40 (6 for 220);
  libc-test takes 6.6 s for one test, and uses batches of 30 (4 for 120).
- The corpus runners' cap of 4 workers (`Math.min(4, …)`) stays: a batch runs with `{jobs}` 1, so the cap no longer
  limits the gate, and it still bounds a run by hand.
- The `npm test` suites are sized at start (`upTo: 8`). `node --test` takes its concurrency only from its command line
  (`--test-concurrency` is refused in `NODE_OPTIONS`), so each workspace's test script passes
  `${CTK_TEST_JOBS:+--test-concurrency=$CTK_TEST_JOBS}` and the suites set `CTK_TEST_JOBS` to `{jobs}`. Unset (by
  hand), the script runs as before.

## 7. What users see

`hosts` shows a ranged job as `2–12 workers, 7 now (batches of 100)`; the server's log and the dashboard's events a
grant changed (`resize j7 on uu: 5 workers`); the dashboard's job data carries `workers` and `upTo`; the database
`jobs.workers`, the largest grant. The scheduler doc, config API, user guide (§3.1 the batch contract, §9.3 writing a
runner) and CLI doc describe it.

## 8. Alternatives considered

- **An elastic pool inside each runner, reading the allowance before each item.** Each runner changes, and the corpus
  runners' compile phase stays serial; batches need no runner change and parallelise it.
- **Kill on shrink, at once.** Loses the work of every item in flight. Winding down costs nothing when items are short,
  and the 60-s stop bounds the overrun when they are not.
- **Lower CPU priority for extras** (`nice`, `SCHED_IDLE`). With autogroup on (it is, on uu) a nice value orders
  processes only within one session; `SCHED_IDLE` tasks in a job's own autogroup still get that group's full share; the
  cgroup CPU controller that would make it work is not delegated on uu (CTK-040 §5). Taking extras back is the
  mechanism that works.
- **Always grant `upTo`, and preempt when work arrives.** Preemption stops a whole job and loses its in-flight items;
  extras are cheaper to take back.

## 9. Tests

- Scheduler: grants at start from spare capacity and not when work waits; growth and shrink of batched jobs; a paused
  or quiet host takes extras back; charges and memory per worker.
- Harness: a fixture runner run in batches (items split, all reported once, each batch in its own work directory); the
  allowance raised and lowered mid-run; a batch stopped after the timeout and its items requeued and reported once; a
  batch that crashes leaves its items unreported.
- Executor: `resize` rewrites the allowance file atomically.
- End to end through a `Remote` and a real executor, with the fixture runner.

## 10. Plan

1. Design (this), config `upTo` and `batch`, catalogue to demand, schema 3.
2. Scheduler: grants, growth, shrink, charges per worker; the driver's `resize`; the executor's allowance file.
3. `job.ts` batches.
4. Suites: torture, c-testsuite and libc-test batched; `npm test` suites `upTo: 8` with `CTK_TEST_JOBS`.
5. Docs; tests; deploy; measure with the database (jobs' run times and requests' latency on an idle uu, before and
   after).
