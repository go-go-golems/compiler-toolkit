---
Title: Profile guided specialization and reuse of Lisp library code
Ticket: CTK-CL-PERF-11
Status: active
Topics:
    - testing
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/backend.ts
      Note: Deployment admission and grouping
    - Path: repo://apps/common-lisp/src/world/image.ts
      Note: Verified pool ordinal
    - Path: repo://packages/run/src/native/window-store.ts
      Note: Persistent native windows
ExternalSources: []
Summary: Select and specialize verified restored Lisp programs from measured training data, then evaluate native window reuse in separate processes.
LastUpdated: 2026-12-16T15:22:00-05:00
WhatFor: Coordinate the PERF-11 implementation and measurements across the performance roadmap.
WhenToUse: Read to locate this ticket’s decisions, experiments and review evidence.
---

# Profile guided specialization and reuse of Lisp library code

## Question

Can a deployment compile the library programs that dominate useful work, specialize their guarded operations and reuse the resulting code in fresh processes at a lower total cost than bytecode? Measure both service latency and the cost of preparing the service. Accept a negative result when it is reproducible.

## Current evidence

- PERF-07's application-only worker removed 6.15% of VM instructions. It ran slower than bytecode in each paired comparison.
- PERF-08's first x86-64 diagnostic found two anonymous repetition functions responsible for 37.58% of VM dispatches and only 10.39% of Lisp entries. Selecting their file added 2,832 native invocations across two reports. The diagnostic identifies candidates for timing.
- The initial guide is written against `23216db`. Implementation and controlled timing follow review of the measured candidates.

## Working documents

- [Analysis, design and implementation guide](design-doc/01-specializing-and-caching-hot-library-programs-using-measured-evidence.md)
- [Diary and reproduction notes](log/01-library-specialization-and-reuse-diary.md)
- [Implementation tasks](tasks.md) and [change history](changelog.md)

## Reproduction

[Recalculate application coverage](scripts/01-app-coverage.py) from the prior [worker table](../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/50-workers.tsv) and compare the [paired output](sources/01-app-coverage.tsv). [Read the library census](scripts/02-library-candidates.py) with a PERF-08 ticket directory argument when using separate worktrees. The [candidate table](sources/02-library-candidates.tsv) retains the image digest, program ordinal, lambda id, source offset, entries, dispatches and operator counts.

The active implementation boundary is the Common Lisp application. Existing toolkit collections and stages provide inspection, deployment plans own admission, the machine owns executable lifetime and the native store owns code reuse. PERF-08 supplies diagnostic data. PERF-09 and PERF-10 can change which candidate sites and transfers are profitable.
