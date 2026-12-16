---
Title: Native Lisp activation records and runtime services
Ticket: CTK-CL-PERF-04
Status: complete
Topics:
    - backend
    - frontend
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/design-doc/01-calling-lisp-functions-and-resuming-the-runtime-from-native-frames.md
      Note: Design and implementation guide
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md
      Note: Project roadmap
ExternalSources: []
Summary: Let generated callers and callees share a bounded execution stack and publish precise state at service exits.
LastUpdated: 2026-12-16T12:26:55.111939081-05:00
WhatFor: Native Lisp activation records and runtime services
WhenToUse: Use after the first guarded call proof and before borrowing heap storage.
---

# Native Lisp activation records and runtime services

**CTK-CL-PERF-04** · Milestone C • execution

Let generated callers and callees share a bounded execution stack and publish precise state at service exits. Use after the first guarded call proof and before borrowing heap storage.

Read the [analysis and implementation guide](../CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/design-doc/01-calling-lisp-functions-and-resuming-the-runtime-from-native-frames.md) first.

## Dependencies

[Performance roadmap](../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md)

- [CTK-CL-PERF-02 · Native calls and guarded specialization across Lisp functions](../CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/design-doc/01-keeping-arithmetic-calls-in-native-code-across-live-definitions.md)

## Working records

- [Implementation checklist](tasks.md)
- [Design diary](log/01-design-diary.md)
- [Implementation diary](log/02-implementation-diary.md)
- [Changelog](changelog.md)

## Reader copy

The [implementation edition](../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/sources/implementation-4.txt) includes the final guide and the project report in the `Implementation` folder below the original.

`CTK-CL-PERF-04 Native frames and services.pdf -> /ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance`

## Project report

[Compiling recursive Lisp calls with precise runtime reentry](reference/01-compiling-recursive-lisp-calls-with-precise-runtime-reentry.md) is available in full in go-go-parc at `51548b9` under `Projects/2026/12/16/PROJECT REPORT - CTK-CL-PERF-04 - Compiling recursive Lisp calls with precise runtime reentry.md`.

One native entry handled 464 child calls on the matched tree. An allocating leaf instead published seventeen frames. Keep private calls opt-in because the extra preparation requires repeated eligible work.
