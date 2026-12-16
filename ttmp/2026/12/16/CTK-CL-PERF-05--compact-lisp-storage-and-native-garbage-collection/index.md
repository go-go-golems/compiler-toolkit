---
Title: Compact Lisp storage and native garbage collection
Ticket: CTK-CL-PERF-05
Status: active
Topics:
    - backend
    - frontend
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/design-doc/01-allocating-and-tracing-lisp-objects-across-the-native-runtime-and-its-host.md
      Note: Design and implementation guide
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/log/02-heap-implementation-diary.md
      Note: Heap implementation diary
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/reference/01-storage-experiment-controls-and-adoption-decision.md
      Note: Measured adoption decision
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md
      Note: Project roadmap
ExternalSources: []
Summary: Control live storage and resident cost with compact metadata, bounded allocation and an exact collector.
LastUpdated: 2026-12-16T10:25:08.178808813-05:00
WhatFor: Compact Lisp storage and native garbage collection
WhenToUse: Use with the frame maps from PERF-04 or to start the independent retention census.
---

# Compact Lisp storage and native garbage collection

**CTK-CL-PERF-05** · Milestone C • memory

Control live storage and resident cost with compact metadata, bounded allocation and an exact collector. Use with the frame maps from PERF-04 or to start the independent retention census.

Read the [analysis and implementation guide](../CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/design-doc/01-allocating-and-tracing-lisp-objects-across-the-native-runtime-and-its-host.md) first. See [the measured adoption decision](reference/01-storage-experiment-controls-and-adoption-decision.md) for the compact heap, optional Node scanner, generated constructor experiment and unresolved anonymous memory.

## Dependencies

[Performance roadmap](../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md)

- [CTK-CL-PERF-01 · Common Lisp performance measurement and workload attribution](../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/design-doc/01-measuring-compiler-cost-execution-and-memory-on-matched-common-lisp-workloads.md)
- [CTK-CL-PERF-04 · Native Lisp activation records and runtime services](../CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/design-doc/01-calling-lisp-functions-and-resuming-the-runtime-from-native-frames.md)

## Working records

- [Implementation checklist](tasks.md)
- [Implementation diary](log/02-heap-implementation-diary.md)
- [Design diary](log/01-design-diary.md)
- [Changelog](changelog.md)

## Reader copy

`CTK-CL-PERF-05 Heap layout and collection.pdf -> /ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance`
