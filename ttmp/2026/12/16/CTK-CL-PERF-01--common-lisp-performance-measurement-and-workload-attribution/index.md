---
Title: Common Lisp performance measurement and workload attribution
Ticket: CTK-CL-PERF-01
Status: active
Topics:
    - testing
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/design-doc/01-measuring-compiler-cost-execution-and-memory-on-matched-common-lisp-workloads.md
      Note: Design and implementation guide
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md
      Note: Project roadmap
ExternalSources: []
Summary: Explain a slow request by matching phase, code path, host and object ownership to the same input.
LastUpdated: 2026-12-16T10:25:01.395061209-05:00
WhatFor: Common Lisp performance measurement and workload attribution
WhenToUse: Begin here before changing runtime or compiler policy.
---

# Common Lisp performance measurement and workload attribution

**CTK-CL-PERF-01** · Milestone A

Explain a slow request by matching phase, code path, host and object ownership to the same input. Begin here before changing runtime or compiler policy.

Read the [analysis and implementation guide](../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/design-doc/01-measuring-compiler-cost-execution-and-memory-on-matched-common-lisp-workloads.md) first. The guide is published. The implementation tasks are tracked separately.

## Dependencies

[Performance roadmap](../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md)

Start from the merged compiler at `ab414dc` and the [recorded worker summary](../../../../../ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10529.tsv).

## Working records

- [Implementation checklist](tasks.md)
- [Design diary](log/01-design-diary.md)
- [Changelog](changelog.md)
- [Reproduce payback](scripts/01-payback.py) and [inspect the result](sources/01-payback.tsv)
- [Conformance comparison](sources/r10231-comparison.txt)

## Reader copy

`CTK-CL-PERF-01 Measurements and workload attribution.pdf -> /ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance`
