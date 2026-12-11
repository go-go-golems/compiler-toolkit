---
Title: Diary
Ticket: CTK-043
Status: active
Topics:
    - gate
    - scheduler
    - timing
    - benchmarks
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "CTK-043's diary: elastic timing in gated"
LastUpdated: 2026-12-11T12:30:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — the request, the reading, the evidence (2026-12-11)

### The request

From the coordinator's brief (the user's words quoted verbatim there):

> The user, 2026-12-11, looking at uu while three build agents ran: "currently how are the cores allocated on uu,
> because quite a few are idle." Then: "can't the timing also be elastic, if we hahve so much idle? we can still grow
> to multiple CPUs ...". I answered with this picture and three options, and the user said "yes" to a ticket:
> - uu (Ryzen 9 3950X, 16 cores / 32 threads, four L3 groups of four cores). A timed run holds its whole L3 group
>   (`timing: { cpus: [15, 11], holds: 4 }` in `.gate.d/01-hosts.ts`) but measures on one CPU. With two timed runs, 8
>   cores were held and 6 of them idle. The gate got the other 8, charged by measured use, and kept 2 for test work.
>   Load was about 10 of 32 CPUs while requests queued. Timed requests are monolithic (one `bench/timed` job of 25–65
>   min) and queue one per timing CPU.
> - Option 1: a timing CPU in every L3 group (15, 11, 7, 3), the extra slots opening only when the gate's queue does
>   not need those cores. CTK-029's calibration (`scripts/02-quiet-calibration.sh`) found that gate work on other
>   groups doesn't move the timed CPU.
> - Option 2: several timed processes in one group (one per core), after a calibration shows the shared L3 and memory
>   bandwidth keep them within uu's drift (≤ 2.7 %).
> - Option 3: split a timing request into items (kernel × build) the scheduler spreads over free timing slots, so a
>   request finishes faster when slots are free. That is what makes it elastic.
> - bling: timed AArch64 runs use only CPU 7 (an X925, `~/ctk-arm64/.timing.lock`); the same ideas may apply to its
>   X925 cores, but those are shared with the user's other work. Decide and say why.

Worktree `compiler-toolkit-wt/gate-043`, branch `ctk-043/elastic-timing` from origin/main 80a7cd2.

### Reading

AGENTS.md; tools/gate/docs/scheduler.md (all), db.md; tools/uu/README.md, timed.sh; tools/bench/uu.sh, bench.ts,
runner.ts, results.ts; tools/bench-js/bench.ts, uu.sh, js.ts (buildJs); tools/bench/programs.ts (buildPrograms,
runProgram); .gate.d/01-hosts.ts, 35-suites-bench.ts, 50-campaigns.ts, 90-events.ts; tools/gate src/scheduler.ts
(hosts, capacity, holds, predict, resize, submit, tryStart, preempt, quietDown), src/types.ts, src/hostd.ts (locks,
groups, startJob), src/remote.ts (start, item lines), src/cli.ts (the timing request, results fetch), job.ts (command
jobs, `{work}`), test/timing.test.ts; CTK-042's design doc; CTK-029's 02-quiet-calibration.sh.

### The gate when I started

`npm run gate -- status --all` (12:00 local): CTK-JS-017 track C's checkpoint r3715 and timing r3729 active; track A's
timings r3739, r3741, r3743, r3745 active (queued). `npm run gate -- hosts`:

```
uu (x64): up, executor connected; may use 8 of 16 cores (timed runs hold 8), 6 charged; load 8.64 9.74 10.43 of 32 CPUs, sampled 4 s ago; CPU pressure 0 %; 34.3 of 62.7 GiB free; a timed run measures (timing lock held); 16 cores beside a timed run
  j3716 test/apps/js @x64, 170 items, 4 cores, 4–16 workers, 4 now (batches of 1), 569 s, for js-017c
  j3730 bench/timed @x64, 1 items, 0 cores, 566 s, for js-017c
  j3724 bench-js-programs @x64, 88 items, 2 cores, 424 s, for js-017c
  j3740 bench/timed @x64, 1 items, 0 cores, 118 s, for js-017a
```

The picture of the brief, live: 8 cores held by two timed runs, load ~9 of 32, four timed requests queued.

### Evidence from the job database

```
npm run gate -- db "SELECT date(started_at/1000,'unixepoch') d, count(*) n, round(avg(wait_ms)/60000.0,1) avg_wait_min, round(max(wait_ms)/60000.0,1) max_wait_min, round(avg(run_ms)/60000.0,1) avg_run_min, round(max(run_ms)/60000.0,1) max_run_min, round(sum(run_ms)/3600000.0,1) run_h FROM job_times WHERE needs LIKE '%\"timing\"%' AND started_at IS NOT NULL AND host='uu' GROUP BY d ORDER BY d"
d           n   avg_wait_min  max_wait_min  avg_run_min  max_run_min  run_h
2026-12-08  11  1             7.1           13.3         36.8         2.4
2026-12-09  11  2             22.3          10.4         36.1         1.9
2026-12-10  20  6.4           53.1          28.9         107          9.6
2026-12-11  40  17.8          47.5          9            30.2         5.7
```

The per-job list since 12-10 (requester, task, wait, run) shows the hand-made split: `js017a-after-k`, `-after-p`,
`-ct-after`, `-c-after`; `ctk-js-017c-uu-after-k`, `-acorn`, `-p2b`, `-p1`, `-p3`; waits of 13-47 min each.

Hourly uu samples against queued timed jobs (queued interval = queued_at to started_at, or to ended_at for a job that
never started):

```
hr             busy  busy_gate  timed_queued  other_queued
2026-12-10 14  9.6   9.6        0.85          4.9
2026-12-10 15  9.5   9.5        0.78          6.57
2026-12-11 00  8.3   8.3        5.4           3.36
2026-12-11 16  10.4  10.4       3.31          0.76
```

(`busy` in hardware threads of 32.) A first version of that query counted jobs that never started and never ended as
queued forever (150 "other" jobs queued at every hour); the version above bounds them.

While at least one timed job was queued (since 12-10):

```
samples_with_timed_queued  avg_timed_queued  avg_timed_running  avg_charged  avg_busy_cores  avg_spare_cores  spare4  spare8  no_gate_queue
1916                       2.9               1.97               4.8          4.5             3.3              463     271     256
```

Quiet-rule waits by day (`last_block_why` memory-heavy, "waiting for uu to quiet", "beside the timed"):

```
d           jobs  wait_min
2026-12-08  24    99
2026-12-09  16    20
2026-12-10  18    307
2026-12-11  7     183
```

### Evidence from uu: build against measurement, and per workload

`scripts/02-build-against-measure.sh` (run on uu: `ssh manuel@uu.local bash -s < …`): for every timed job directory since 12-10,
the job's start (status.json), the `before:` line of timed.sh in its log (the measurement's start) and end.json's
mtime. A first version read `status.json`'s `started` as a number (it is an ISO string) and grepped `^before:` (the
line is not at the start of the log line) and printed nothing; fixed. Sums:

```
jobs 39: total 673 min, build 221 min (33 %), measure 451 min
jobs 33 (no compile-time runs): total 604 min, build 221 min (37 %), measure 383 min
```

Examples: `js017a-after-k total=952 build=587 measure=365`, `ctk-js-017c-uu-final-p1 total=861 build=596 measure=265`,
`js016-before total=5351 build=2280 measure=3071`.

`scripts/03-seconds-per-workload.js` on uu (`node … ~/ctk-uu/results 2026-12-10T00:00:00Z`) over `~/ctk-uu/results/*.json` since 12-10: per results file the workloads' measured
seconds; medians 7-80 s, the largest `coremark/coremark-2k-performance` 447 s, `js/picomatch-many` 458 s,
`micropython/micropython` 374 s.

### Decisions so far

The design doc (design-doc/01) is written from this: build off the slot (one gate job per request into a shared
directory), measure items per workload (kernels, program projects, JS workloads), slots in all four groups with two
firm and two elastic, C1 deciding on several slots per group. bling: no change (§8 of the design).

### Calibration C1 submitted

`scripts/01-calib-in-group.sh` and `gate/55-calib-in-group.ts` (replaces the timing family's argv with the script).
Checked the group/other-cores computation on uu:

```
cpu 15 group: 12 13 14 15 28 29 30 31  others: 12 13 14
cpu 11 group: 8 9 10 11 24 25 26 27  others: 8 9 10
```

```
$ npm run gate -- link ttmp/2026/12/11/CTK-043--…
.gate.d/55-calib-in-group.local.ts -> ttmp/…/gate/55-calib-in-group.ts
$ git commit … (68d684c)
$ npm run gate -- timing --label ctk043-c1-group --detach
uu: copied 3353 files of tree f6ee18d601905bf8 in 5.7 s
submitted r3772: timing timing/ctk043-c1-group: 1 items, expected about 25 min (measured times)
$ npm run gate -- explain r3772
  bench/timed @x64, 1 items: queued 4 s, rank 0: timing on uu is held by j3740, j3744
```

It waits behind track A's timed runs (j3740 measuring, j3744 next, two more of track A queued).
