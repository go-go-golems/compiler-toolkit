---
Title: Diary
Ticket: CTK-041
Status: active
Topics:
    - gate
    - scheduling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-08T18:41:24.612647314-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-08 - Entry Title

<!-- Log entry content -->

## 2026-12-08 - Entry Title

<!-- Previous log entry -->

## 1. The request and the design

The user, verbatim:

> so r1564 also just seems to use one core, is that expected / is that something the requester could update, and
> also, can we have jobs that say "hey, i want 2, but if you have more free, i can start some more process" and then
> depending on we can kill those when we again need more, or somehow wind them down / let them run out (with a
> timeout or so), so that we can benefit from an empty machine when we have access

To the proposal (a charge-cap fix in CTK-040, and this ticket with a start-sized step and a resizable step): "yes. and
make sure the docs and user guide and all that are up to date".

The first proposal had each runner's worker pool reread an allowance before each item. Reading the runners changed
that:
- `gcc-torture.ts` compiles all programs in `compileAll` (`corpus.ts:138`), a synchronous `map` on the main thread, and
  only then runs them `jobs` at a time (`runEngine`);
- `realworld.ts` and the corpus runners cap their workers at 4 (`Math.min(4, …)`), with no stated reason.

A pool that grows would only widen the run phase. The design instead batches items in `job.ts`: several runner
processes, each on a subset named by `GATED_ITEMS`, started while the allowance permits. This needs no runner change,
parallelises the compile phase too, winds down by starting no batch, and can stop a batch after a timeout and requeue
what it did not report. The design doc was written before any code.

Branch `ctk-041/elastic`, from `ctk-040/overcommit` f1b1a5b (it needs the charges).

## 2. The implementation

**Scheduler** (`src/scheduler.ts`).
- A demand and a job carry `upTo` and `batch` from the suite (`catalogue.ts`), and a job its grant `workers` and its
  largest grant `workersMost`.
- `predict` takes a number of workers; a queued job is predicted at its least. At start, `tryStart` grants extras one
  worker at a time while the charge and the memory plan fit and `extrasAllowed` holds:
  - overcommit is on;
  - the host is not paused, quiet or preparing for a timed run;
  - no other job of the architecture is queued and ready;
  - no reservation is on that host.
- A new `resize` pass runs after the queue in each `schedule`:
  - on a paused or quiet host, batched jobs go back to their least;
  - when a job waits for cores or memory, extras are taken back one worker at a time until it fits, and the queue is
    tried again;
  - when nobody waits, the job with the least of its range grows by one, repeatedly, while it fits.
- Each change is a new action, `{type: 'resize', job, host, workers}`. The driver sends `{op: 'resize'}`, the executor
  rewrites `DIR/workers`, and `local.ts` and the simulator ignore it.

**The model** (`src/use.ts`). Figures are per worker. `add` takes the job's workers (`workersMost`, or its cores), and
`fromDb` divides by `COALESCE(workers, cores, 1)`. `get` returns `workers: 1`. `predict` scales by `workers / (u.workers
?? j.cores)`, so a fixed job's charge is what CTK-040 computed.

**Database.** Schema 3 adds `jobs.workers`, the largest grant. A file of schema 2 gains the column when it opens.

**Harness.**
- `batches.ts` holds `runBatches`, `readAllowance` and `writeAllowance`.
- `job.ts` calls `runBatches` for a suite with `batch` and more than one item, wrapped like a whole job (taskset,
  strace). Its `{jobs}` is 1 batched, otherwise the grant.
- The executor writes the allowance at start and on `resize`.
- `batches.ts` is now part of the harness fingerprint (`HARNESS_FILES`).

**Displays.**
- `hosts` adds `2–12 workers, 7 now (batches of 100)`.
- The dashboard's job data carries `workers` and `upTo`.
- `config.ts` validates `upTo` (at least `jobs`) and `batch` (needs a lister and `report: 'records'`).

**Two changes to the design while building.** Both were written into the design doc after the code; it is truthful
again now.
1. **Start-time extras.** A job sized at start holds its extras until it ends, and they are part of its charge. So a
   job arriving later can wait behind them, and the design's line that "a later arrival is still admitted beside it"
   was wrong. Such a job now gets extras only when its family was measured, and only up to half of what is spare
   beside its least.
2. **Shrinking for memory.** The first shrink counted only cores. The scheduler test "late job" then waited for
   memory: with no measured memory, the plan books a job's share of the budget by its width, so the grown job held all
   of it. The shrink now takes workers back until the waiting job fits by cores and memory.

**Measurements for batch sizes.** Laptop, rough sizing figures, not timings.
- `gcc-torture.ts --engines native --jobs 1` took 2.09 s wall on one program and 3.28 s on forty.
- `libc/test.ts --engines native` took 6.58 s on one test.
- Item counts: torture 1,644, c-testsuite 220, libc-test 120.
- Resulting batches: torture 100, c-testsuite 40, libc-test 30.

**Requester side.**
- `node --test` refuses `--test-concurrency` in `NODE_OPTIONS`:

      $ NODE_OPTIONS=--test-concurrency=3 node -e …
      node: --test-concurrency= is not allowed in NODE_OPTIONS

- So the 14 workspaces' test scripts now pass `${CTK_TEST_JOBS:+--test-concurrency=$CTK_TEST_JOBS}`, and the
  `npm test` suites set `CTK_TEST_JOBS: '{jobs}'` and `upTo: 8`.
- The torture suite is now `jobs: 2, upTo: 12, batch: 100`, c-testsuite `jobs: 2, upTo: 8, batch: 40`, and libc-test
  `jobs: 1, upTo: 4, batch: 30`.

**Tests.**
- `test/elastic.test.ts` has 7 tests: grants at start, growth and shrink before preemption, the per-worker model,
  batches split, the allowance raised and lowered, a crash and a stop, and the allowance file.
- `test/remote.test.ts` has a batched job end to end through a real executor and `job.ts`, enforced and traced: 20
  items, 4 at once.
- The fixture runner can now crash on an item (`die…`).

**A failing test, by load.** In the full suite, "remote: a preempted job keeps what it finished" failed twice:

    AssertionError [ERR_ASSERTION]: the slow suite ran in 1 jobs

- It passes alone, and with four test files at once (twice).
- The CTK-040 branch passed 240 of 240 in the same full run.
- The test's slow job is 20 items of 400 ms. The test job is submitted after the first line and preempts 2 s later,
  after its items are listed on the host by a node process. Under the full suite's load, now heavier with the batch
  tests' runner processes, the slow job ended before it was preempted.
- The items are now 800 ms, which doubles the margin.

**First full runs.**
- 248 tests: 246 pass. The second failure was the harness-closure test, which lacked `batches.ts`, now added.
- After that fix: 247 of 248.

**The plan snapshot.** `same-plans.test.ts` compares every family and plan with the phase-7 snapshot and accepts only
the differences it lists. CTK-041's changes were added as its difference 4:
- the elastic families' definitions;
- the torture families' cores;
- the demands' `upTo` and `batch`.

Its test passes, and the full suite passes 248 of 248 (three runs in all after the 800-ms change; the preemption test
passed in each).

**`CTK_TEST_JOBS`.** Six test files of 400 ms, through the scripts' expansion:
- unset, they started at 0 0 7 12 15 15 ms;
- with `CTK_TEST_JOBS=2`, at 0 5 444 447 889 902 ms.

`tools/bench`'s `npm test` passes with the variable set and unset.

## 3. The baseline, before deploying

From the job database on uu, before CTK-041 (`npm run gate -- db …`; jobs of the last week with more than 100
items):

| family (native) | jobs | mean s | min s | max s | mean p90 threads | cores | mean peak RSS GiB |
|---|---|---|---|---|---|---|---|
| corpus/c-testsuite | 34 | 65 | 51 | 91 | 1.59 | 2 | 0.71 |
| corpus/torture | 36 | 128 | 1 | 230 | 2.08 | 4 | 1.77 |
| libc-test | 20 | 176 | 64 | 266 | 1.37 | 1 | 1.28 |

The `npm test` suites, jobs of 30 s or more over two days, split at the CTK-040 deployment (23:11 UTC). "Floating"
means jobs ran on every gate CPU, and `node --test` then ran up to 23 files at once:

| family | CPUs | jobs | mean s | min s | mean p90 threads |
|---|---|---|---|---|---|
| test/apps/c | floating | 3 | 306 | 290 | 11.58 |
| test/apps/c | pinned | 41 | 232 | 43 | – |
| test/apps/wasm | floating | 3 | 81 | 74 | 12.76 |
| test/apps/wasm | pinned | 29 | 81 | 60 | – |
| test/apps/workbench | floating | 2 | 243 | 220 | 2.92 |
| test/apps/workbench | pinned | 21 | 164 | 146 | 2.64 |
| test/tools/gate | floating | 5 | 44 | 41 | 3.36 |
| test/tools/gate | pinned | 19 | 39 | 30 | 2.68 |

The floating runs are few and ran beside more work, but none was faster. Running 23 files at once bought nothing and
used 12 threads, so `--test-concurrency={jobs}` with `upTo: 8` costs these suites nothing measurable.

**The real torture runner in batches (laptop).** I ran 300 programs (lines 400–699 of the native list) in one process
(`--jobs 1`), and through `runBatches` with batches of 100, three at once:
- one process: 40.44 s;
- batched: 24.99 s, `{"code":0,…,"batches":3,"most":3,"requeued":0}`;
- 300 lines each, the same keys and the same outcomes (292 pass, 8 fail).

The times are a rough laptop figure; the measurement that counts is on uu, from the job database.

## 4. Elastic jobs in a full `pr` gate: no grants

In r1714, the `pr` gate of the combined branch (CTK-040 to 042, with uu at 8 gate cores), no elastic job grew beyond
its least: every job's `workers` equals its `cores`. Selected from the job database (`created_for='r1714'`):

| family | cores | workers | s | p90 threads | mean threads | peak GiB |
|---|---|---|---|---|---|---|
| corpus/c-testsuite | 2 | 2 | 74 | 2.92 | 2.71 | 1.08 |
| corpus/torture | 2 | 2 | 205 | 2.88 | 2.69 | 2.40 |
| libc-test | 1 | 1 | 273 | 1.48 | 1.31 | 0.95 |
| test/apps/c | 4 | 4 | 221 | 5.87 | 4.66 | 3.53 |
| test/apps/wasm (x64) | 4 | 4 | 75 | 5.55 | 3.03 | 1.43 |
| test/apps/workbench | 2 | 2 | 173 | 2.54 | 1.69 | 1.62 |
| test/tools/gate | 2 | 2 | 100 | 1.38 | 0.96 | 0.82 |

This is the rule as designed: extras come only from capacity nothing of the architecture is queued for, and x64 work
was queued for the whole gate.

The cost is in the least:
- The torture corpus's least went from 4 cores to 2. In a busy gate it took 205 s, against a mean of 128 s at 4 cores
  (§3).
- libc-test took 273 s against a mean of 176.

The batched suites now use what they are given: 2.7 threads on average for 2 workers, against p90 figures of 2.08 and
1.59 before. They need the idle machine to go faster.

These are single jobs on a host with 8 gate cores (CTK-042's fixed reservation), so they compare loosely. The 16-core
configuration and the next runs will show more.
