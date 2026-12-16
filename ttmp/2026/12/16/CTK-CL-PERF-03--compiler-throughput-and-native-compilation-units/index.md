---
Title: Compiler throughput and native compilation units
Ticket: CTK-CL-PERF-03
Status: active
Topics:
    - frontend
    - backend
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/design-doc/01-choosing-when-and-how-much-common-lisp-code-to-compile.md
      Note: Design and implementation guide
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/log/02-compiler-throughput-implementation-diary.md
      Note: Implementation diary and reproduction steps
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/reference/01-choosing-and-measuring-the-native-preparation-unit.md
      Note: Implementation report and evidence
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md
      Note: Project roadmap
ExternalSources: []
Summary: Cut unnecessary preparation by measuring entry demand, transformation costs and shared object construction.
LastUpdated: 2026-12-16T10:25:04.742131228-05:00
WhatFor: Compiler throughput and native compilation units
WhenToUse: Use for improving compile-to-first-answer cost and sustained editing workflows.
---

# Compiler throughput and native compilation units

**CTK-CL-PERF-03** · Milestone B • compilation

Cut unnecessary preparation by measuring entry demand, transformation costs and shared object construction. Use for improving compile-to-first-answer cost and sustained editing workflows.

Read the [analysis and implementation guide](../CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/design-doc/01-choosing-when-and-how-much-common-lisp-code-to-compile.md) first. The guide is published. The implementation tasks are tracked separately.

## Dependencies

[Performance roadmap](../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md)

- [CTK-CL-PERF-01 · Common Lisp performance measurement and workload attribution](../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/design-doc/01-measuring-compiler-cost-execution-and-memory-on-matched-common-lisp-workloads.md)

## Working records

- [Implementation checklist](tasks.md)
- [Implementation and matched measurements](reference/01-choosing-and-measuring-the-native-preparation-unit.md)
- [Implementation diary](log/02-compiler-throughput-implementation-diary.md)
- [Design diary](log/01-design-diary.md)
- [Changelog](changelog.md)

## Reader copy

`CTK-CL-PERF-03 Compilation policy and throughput.pdf -> /ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance`
