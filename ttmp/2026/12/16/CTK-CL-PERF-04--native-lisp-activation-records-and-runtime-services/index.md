---
Title: Native Lisp activation records and runtime services
Ticket: CTK-CL-PERF-04
Status: active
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
LastUpdated: 2026-12-16T10:25:06.424963833-05:00
WhatFor: Native Lisp activation records and runtime services
WhenToUse: Use after the first guarded call proof and before borrowing heap storage.
---

# Native Lisp activation records and runtime services

**CTK-CL-PERF-04** · Milestone C • execution

Let generated callers and callees share a bounded execution stack and publish precise state at service exits. Use after the first guarded call proof and before borrowing heap storage.

Read the [analysis and implementation guide](../CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/design-doc/01-calling-lisp-functions-and-resuming-the-runtime-from-native-frames.md) first. The guide is published. The implementation tasks are tracked separately.

## Dependencies

[Performance roadmap](../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md)

- [CTK-CL-PERF-02 · Native calls and guarded specialization across Lisp functions](../CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/design-doc/01-keeping-arithmetic-calls-in-native-code-across-live-definitions.md)

## Working records

- [Implementation checklist](tasks.md)
- [Design diary](log/01-design-diary.md)
- [Changelog](changelog.md)

## Reader copy

`CTK-CL-PERF-04 Native frames and services.pdf -> /ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance`
