---
Title: Profile guided specialization and reuse of Lisp library code
Ticket: CTK-CL-PERF-11
Status: complete
Topics:
    - testing
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/node-feedback.ts
      Note: Public image and execution profile owner
    - Path: repo://apps/common-lisp/src/world/backend.ts
      Note: Deployment admission and grouping
    - Path: repo://apps/common-lisp/src/world/image.ts
      Note: Verified pool ordinal
    - Path: repo://packages/run/src/native/window-store.ts
      Note: Persistent native windows
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/scripts/05-study.py
      Note: Training and service timing protocol
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/scripts/06-read.py
      Note: Independent reader for measurements
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/scripts/07-random.py
      Note: Controlled source of workload variation
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/scripts/08-cost.py
      Note: Preparation costs in fresh processes
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/scripts/09-economics.py
      Note: Bounds on cumulative deployment cost
ExternalSources: []
Summary: Select and specialize verified restored Lisp programs from measured training data, then evaluate native window reuse in separate processes.
LastUpdated: 2026-12-16T22:39:56.944340255-05:00
WhatFor: Coordinate the PERF-11 implementation and measurements across the performance roadmap.
WhenToUse: Read to locate this ticket’s decisions, experiments and review evidence.
---

# Profile guided specialization and reuse of Lisp library code

## Question

Can a deployment compile the library programs that dominate useful work, specialize their guarded operations and reuse the resulting code in fresh processes at a lower total cost than bytecode? Measure both service latency and the cost of preparing the service. Accept a negative result when it is reproducible.

## Current evidence

- PERF-07's application-only worker removed 6.15% of VM instructions. It ran slower than bytecode in each paired comparison.
- PERF-08's first x86-64 diagnostic found two anonymous repetition functions responsible for 37.58% of VM dispatches and only 10.39% of Lisp entries. Selecting their file added 2,832 native invocations across two reports. The diagnostic identifies candidates for timing.
- The implementation starts from `23216db` and uses the shared measured service protocol from `dff0225`. The [complete checkpoint](sources/06-checkpoint.log) passed all 434 planned items. The [two-host fresh-process check](sources/05-service.txt) verified image identity, verified-site selection, compatible grouping, native store hits, changed build and specialization misses and held-out responses. [SBCL confirmed both outputs](sources/05-reference.txt).
- The chosen cohort included four real library programs in two source files. Grouping produced two independently reusable code images. The [controlled state experiment](sources/07-random.txt) traced one source of work variation to the random state used by Alexandria.
- The [66-worker service study](sources/clperf11-library.summary.tsv) recorded [the reason for each decision](sources/clperf11-library.decision.json). Every native training policy lost to bytecode in every matched rotation. The four-program policy removed 52.73% of VM steps but added 2,016 invocations per REPORT. [Per-prefix costs](sources/clperf11-library.economics.tsv) show no native win through answer 1,001.
- [Matched comparisons](sources/clperf11-library.pairs.tsv) isolated two benefits within native deployment. Restricting call guards to observed names saved a median of 569 ms at startup. On changed input, populated products saved 1,539 ms at startup and 806 ms including the block against an empty store. The VM remained faster across the whole deployment.
- The [25-worker preparation study](sources/clperf11-preparation.pairs.tsv) measured +15.70 ms for copying, identifying and reading a profile against raw preparation. Obtaining verified sites added +507 ms on the separate short worker transaction against a read-only control.

## Working documents

- [Analysis, design and implementation guide](design-doc/01-specializing-and-caching-hot-library-programs-using-measured-evidence.md)
- [Diary and reproduction notes](log/01-library-specialization-and-reuse-diary.md)
- [Implementation tasks](tasks.md) and [change history](changelog.md)

## Reproduction

[Recalculate application coverage](scripts/01-app-coverage.py) from the prior [worker table](../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/50-workers.tsv) and compare the [paired output](sources/01-app-coverage.tsv). [Read the library census](scripts/02-library-candidates.py) with a PERF-08 ticket directory argument when using separate worktrees. The [candidate table](sources/02-library-candidates.tsv) retains the image digest, program ordinal, lambda id, source offset, entries, dispatches and operator counts.

The active implementation boundary is the Common Lisp application. Existing toolkit collections and stages provide inspection, deployment plans own admission, the machine owns executable lifetime and the native store owns code reuse. PERF-08 supplies diagnostic data. PERF-09 and PERF-10 can change which candidate sites and transfers are profitable.

For a new controlled run, follow sections 8 and 9 of the guide. The [Gate extension](gate/78-library.ts) registers two-host service checks and chooses the long service or short preparation study through [08-time.sh](scripts/08-time.sh). Use [06-read.py](scripts/06-read.py) and [09-economics.py](scripts/09-economics.py) with the [service data](sources/clperf11-library.jsonl). Run [08-cost.py](scripts/08-cost.py) with `read` for the [preparation data](sources/clperf11-preparation.jsonl). The scripts recompute the worker order and validate responses before summarizing measurements. Section 10 explains the results and limits.

## Project report

[Choosing which Lisp programs to compile from recorded execution](reference/01-choosing-which-lisp-programs-to-compile-from-recorded-execution.md) is available in full in go-go-parc at `c29979a` under `Projects/2026/12/17/PROJECT REPORT - CTK-CL-PERF-11 - Choosing which Lisp programs to compile from recorded execution.md`.

Image-bound training produced a reusable deployment policy. The four selected programs removed 52.73% of bytecode dispatches but added 1.306 s to the report block. Keep the VM on this workload. Reusing both native products saved 1.539 s of startup against an empty native store.
