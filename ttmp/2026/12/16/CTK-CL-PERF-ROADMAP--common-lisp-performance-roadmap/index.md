---
Title: Common Lisp performance roadmap
Ticket: CTK-CL-PERF-ROADMAP
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/design-doc/01-measuring-compiler-cost-execution-and-memory-on-matched-common-lisp-workloads.md
      Note: First milestone
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md
      Note: Design and implementation guide
ExternalSources: []
Summary: Separate startup, throughput and memory decisions using the system merged in PR 126.
LastUpdated: 2026-12-16T10:24:55.796627419-05:00
WhatFor: Common Lisp performance roadmap
WhenToUse: Use this first to choose a workstream or revise the plan after new measurements.
---

# Common Lisp performance roadmap

**CTK-CL-PERF-ROADMAP** · Milestone A through D

Separate startup, throughput and memory decisions using the system merged in PR 126. Use this first to choose a workstream or revise the plan after new measurements.

Read the [analysis and implementation guide](../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md) first. The guide is published. The implementation tasks are tracked separately.

## Workstreams

- [CTK-CL-PERF-01 · Common Lisp performance measurement and workload attribution](../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/design-doc/01-measuring-compiler-cost-execution-and-memory-on-matched-common-lisp-workloads.md)
- [CTK-CL-PERF-02 · Native calls and guarded specialization across Lisp functions](../CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/design-doc/01-keeping-arithmetic-calls-in-native-code-across-live-definitions.md)
- [CTK-CL-PERF-03 · Compiler throughput and native compilation units](../CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/design-doc/01-choosing-when-and-how-much-common-lisp-code-to-compile.md)
- [CTK-CL-PERF-04 · Native Lisp activation records and runtime services](../CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/design-doc/01-calling-lisp-functions-and-resuming-the-runtime-from-native-frames.md)
- [CTK-CL-PERF-05 · Compact Lisp storage and native garbage collection](../CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/design-doc/01-allocating-and-tracing-lisp-objects-across-the-native-runtime-and-its-host.md)
- [CTK-CL-PERF-06 · Persistent native code and fast Lisp application startup](../CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/design-doc/01-restoring-a-compiled-lisp-application-without-rebuilding-its-native-code.md)
- [CTK-CL-PERF-07 · Performance retrospective and release qualification](../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/design-doc/01-making-a-performance-decision-for-the-shared-toolkit-and-common-lisp.md)

## Working records

- [Implementation checklist](tasks.md)
- [Design diary](log/01-design-diary.md)
- [Changelog](changelog.md)

## Reader copy

`CTK-CL-PERF-ROADMAP Roadmap and engineering decisions.pdf -> /ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance`
