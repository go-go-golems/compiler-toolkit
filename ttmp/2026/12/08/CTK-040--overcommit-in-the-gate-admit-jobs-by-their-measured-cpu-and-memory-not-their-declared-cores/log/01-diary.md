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
