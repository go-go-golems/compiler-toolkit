---
Title: Requalifying Common Lisp performance across applications
Ticket: CTK-CL-PERF-12
Status: active
Topics:
    - testing
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Execution, roots and controls
    - Path: repo://apps/common-lisp/src/world/native-stack.ts
      Note: Earlier stack planning and publication
    - Path: repo://packages/toolkit/docs/api-design.md
      Note: Public component principles
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/02-compare.py
      Note: Historical registry joins
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/21-combined.mjs
      Note: Application and deployment interactions
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/00-input.py
      Note: Pin module names and relative import declarations
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/00-modules.json
      Note: Independent workload input
ExternalSources: []
Summary: Requalify the new paths on a separate workload and review the toolkit before changing any defaults.
LastUpdated: 2026-12-16T15:14:19.404143688-05:00
WhatFor: Requalifying Common Lisp performance across applications
WhenToUse: Use when the individual implementations are ready for combined review.
---

# Requalifying Common Lisp performance across applications

**CTK-CL-PERF-12** · Milestone H · [Common Lisp performance roadmap](../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/index.md)

Requalify the new paths on a separate workload and review the toolkit before changing any defaults. Use when the individual implementations are ready for combined review.

Start with the [design and implementation guide](design-doc/01-checking-the-compiler-against-sbcl-on-a-second-application-and-reviewing-the-toolkit.md). The [task list](tasks.md), [engineering diary](log/01-cross-application-qualification-diary.md) and [changelog](changelog.md) record the experiments, decisions and revisions.

## Related work

- [CTK-CL-PERF-07 · Performance retrospective and release qualification](../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/index.md)
- [CTK-CL-PERF-08 · Attributing the Common Lisp performance gap with SBCL](../CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/index.md)
- [CTK-CL-PERF-09 · Native operations on a complete Common Lisp application path](../CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/index.md)
- [CTK-CL-PERF-10 · Shared native calls and precise Common Lisp suspension](../CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/index.md)
- [CTK-CL-PERF-11 · Profile guided specialization and reuse of Lisp library code](../CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/index.md)

## Frozen input and delivery

The [input](sources/00-modules.json) records 149 source modules and 985 distinct local dependencies. Its [generator](scripts/00-input.py) reads the earlier release tree. The guide explains what every direction and ordering means. See the [reader delivery](../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/sources/reader-next-12.txt) for the first reMarkable edition.
