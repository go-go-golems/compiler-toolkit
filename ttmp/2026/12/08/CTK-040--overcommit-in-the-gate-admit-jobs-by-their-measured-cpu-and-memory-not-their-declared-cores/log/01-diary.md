---
Title: Diary
Ticket: CTK-040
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
LastUpdated: 2026-12-08T18:00:48.066488455-05:00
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

The user, verbatim, after CTK-037's live numbers ("jobs use a third of the threads they are given"):

> ok, so yes. Can we also optimistically schedule / overcommit? What do you think algorithmically would be ideal here?

I proposed admission by measured use with a memory budget, a CPU-pressure guard, unpinned jobs, per-job memory
cgroups and no overcommit beside timed runs. The user: "yes, do both" (this, and CTK-039, a separate subagent's fix
for CTK-032's exception-poll slowdown).

Facts checked on uu before designing:
- `/proc/pressure/cpu` and `/proc/pressure/memory` exist (kernel 6.5.0-41);
- the user's systemd manager delegates `memory pids` only (no CPU controller);
- `systemd-run --user --scope -p CPUWeight=50 -p MemoryHigh=1G true` exits 0;
- a user scope has `memory.peak`, `memory.high`, `cpu.stat`, `cgroup.kill`, `cgroup.freeze`;
- `kernel.sched_autogroup_enabled` = 1;
- AMD Ryzen 9 3950X, 16 cores, 2 threads per core, 4 L3 instances.

The code: jobs are pinned with `taskset -c` in `job.ts` (the tree's code) to the CPUs the driver sends; the driver takes
them with `Cores.take` (least loaded first, so it already tolerates overlap). A suite's `{jobs}` placeholder is
`suite.jobs`, independent of the width.

The measurement that changed the design: mean threads against 10-second windows (on CTK-037's pulled live.db, the two
`pr` gates). Two-worker jobs average 1.3 threads but reach 2.0 in bursts; the 90th percentile of their windows is
1.5–1.8 (workbench 2.64, torture 2.25). Charging the mean would oversubscribe at bursts; charging in physical cores gains
nothing. The design charges the 90th percentile of windows in hardware threads, so the capacity comes from SMT siblings
and from bursts not coinciding; that cost is to be measured, not assumed. Written as the design doc before any code; the
per-job cgroups are deferred there (§5), with the reason.

## 2. Implementation, deployment, and quiet timing by phase

Implemented as designed (af32476): schema 2 with a migration and the p90 backfill, PSI and meminfo in the executor's
load sample, `use.ts`, charges and memory planning in the scheduler, floating CPUs, display and docs, and
`test/overcommit.test.ts` (9 tests). The existing 125 scheduler, scenario, driver and database tests passed unchanged:
without a model every charge is the width. `npm test`: 237 of 237.

Deployed at 23:11:12 UTC (pid 1554237, gate code 6ac8f26dc2cf) after `hosts` showed nothing running. The version-1
database was copied first to `~/ctk-uu/gate-history/gate.v1-20261209.db` (17.3 MB): older gate code refuses a
version-2 file (it records nothing; the gate goes on). server.log: `db: measured use of 23 families on their hosts (1 ms)`.

This branch's `pr` (r1526) a minute later; `hosts`:

```text
uu (x64): up, executor connected; may use 12 of 12 cores, 9.53 charged; load 2.63 0.68 0.87 of 32 CPUs, sampled 3 s ago; CPU pressure 8 %; 56.9 of 62.7 GiB free; 12 cores beside a timed run
  j1535 realworld-rt/micropython engine=native @x64, 393 items, 2 cores (charged 1.01, as measured), 9 s, for overcommit
  …
  j1530 corpus/torture engine=native @x64, 1644 items, 4 cores (charged 1.24, as measured), 9 s, for overcommit
```

Nine jobs declaring 19 cores ran, charged 9.53. Then CTK-039's timed baseline (j1539, `exn-poll-base`) started, and
r1526's three memory-heavy jobs were stopped and queued (`explain`: "memory-heavy: it waits while j1539 times on uu").
The user: "so it's blocking everything but just using one core, why is that, and why is it expected?" Answer: the quiet
rule held for the whole timed job, including its ~6-minute sequential build (CTK-036 §8.1), and CTK-029's calibration had
found torture beside a timed run within uu's drift. The user then: "j1544 started actualy. yes." (j1544: CTK-039's
second timed run.)

Design doc §3.6 first (ae4819d), then the code. `timed.sh` holds `~/ctk-uu/.timing.lock` from after the build to its end,
and tries `flock -n` first, so the executor reads `/proc/locks` and never touches the lock (`usage.ts` lockHolder,
readLockHolder; `hostd.ts` watchLock every second, `{ev:'timing', held}` on a change, `timingLock` in load samples).
The scheduler (`setMeasuring`, a `preparing` map):
- while the timed job builds, preemptible work runs, memory-heavy included, and non-preemptible memory-heavy work waits;
- when the lock is taken, the quiet rule applies and `quietDown` stops preemptible memory-heavy work;
- a timed job waits to start only for non-preemptible work;
- an executor that does not report the lock keeps today's whole-job rule.

A mistake on the way: the preempt loop destructured `this.quiet` as job→host, but it is host→job. Three tests failed
with `Error: no host j54 (uu, bling)` until fixed.

Three tests added: the two phases, the start rule with and without the lock reported, and the lock reader against a real
`flock -x FILE sleep 30`. With `setMeasuring` made a no-op both phase tests fail; restored, they pass. `npm test`: 240
of 240.

## 3. A charge above the width, and the docs

r1526 passed: `PASS pr ctk-040/overcommit (r1526) on tree a1f4927731d61783 after 16:00: 5957 items, 2745 run, 0 shared,
3212 already proven`. Quiet timing by phase was deployed at 23:31:33 UTC (pid 1605587, gate code 0d7839af49f6) after
another agent's `test` r1564 ended. server.log: `db: measured use of 26 families on their hosts (2 ms)`. The final
`pr` r1583 was submitted.

The user, verbatim:

> so r1564 also just seems to use one core, is that expected / is that something the requester could update, and
> also, can we have jobs that say "hey, i want 2, but if you have more free, i can start some more process" and then
> depending on we can kill those when we again need more, or somehow wind them down / let them run out (with a
> timeout or so), so that we can benefit from an empty machine when we have access

r1564's jobs, from the database:
- `test/apps/js` on uu: 1.86 threads on average, p90 2.9;
- `test/apps/js` on bling: 1.08, p90 1.16;
- `test/tools/gate` on uu: 2.17, p90 5.2.

`node --test` runs `os.availableParallelism() - 1` files at once, and that number follows the CPU affinity
(`taskset -c 0,1 node -e …availableParallelism()` prints 2). On bling, pinned to 2 CPUs, that means one test file at a
time. On uu, floating over 24, up to 23 at once.

That exposed a flaw of mine: the charge was clamped to the width, so `test/tools/gate`, measured at 2.9 cores, was
charged 2. The user: "yes. and make sure the docs and user guide and all that are up to date". Cancelled r1583 (its tree
was stale).

Design doc §3.1 first: the charge is measured use, at most the host's cores, and on a paused or quiet host the larger of
width and measured. Then `predict`, the displays (`!==` instead of `<`), and the tests (5.2 threads on a 4-core SMT host
is charged 2.86; 80 threads, 4; paused, 2.86 still).

Docs audit, updated to match:
- `scheduler.md` (charges);
- `config-api.md` (`jobs`, host `cores`: no longer "runs pinned");
- the user guide: what a suite declares; `explain`'s reasons; the `hosts` example from r1526's real output; §9.3, "take
  your parallelism from `{jobs}`";
- `cli.md` (`hosts`);
- `dashboard.md` (lanes are the cores given);
- the README.

`npm test`: 240 of 240.

The elastic-jobs part of the request is CTK-041, on a branch of its own after this one.
