---
Title: Common Lisp performance measurement and workload attribution
Ticket: CTK-CL-PERF-01
Status: complete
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
LastUpdated: 2026-12-16T11:49:25.498605988-05:00
WhatFor: Common Lisp performance measurement and workload attribution
WhenToUse: Begin here before changing runtime or compiler policy.
---

# Common Lisp performance measurement and workload attribution

**CTK-CL-PERF-01** · Milestone A

Explain a slow request by matching phase, code path, host and object ownership to the same input. Begin here before changing runtime or compiler policy.

Read the [analysis and implementation guide](../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/design-doc/01-measuring-compiler-cost-execution-and-memory-on-matched-common-lisp-workloads.md) first.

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

The [implementation edition](../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/sources/implementation-1.txt) includes the final guide and the project report in the `Implementation` folder below the original.

`CTK-CL-PERF-01 Measurements and workload attribution.pdf -> /ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance`

## Completed measurements

[Read the technical report](reference/01-measuring-the-cost-of-compiling-and-running-common-lisp-programs.md) and [implementation diary](log/02-implementation-diary.md). The complete Obsidian article is in go-go-parc at `9d32224`.

| Study | Request | Evidence |
|---|---|---|
| Scalar, compiler and SBCL | r10551 | [Summary](sources/clperf01-scalar.tsv) and [load payback](sources/clperf01-payback.tsv) |
| ASDF cold and restored | r10546 | [Six orders](sources/clperf01-system.tsv) |
| CL-PPCRE and Alexandria | r10606, r10619 | [Reference](sources/r10606-reference.txt) and [phase deltas](sources/clperf01-events.tsv) |
| FORMAT driver | r10553 | [Reference and boundary cases](sources/r10553-format.txt) |

[Rebuild](scripts/04-index.py) the [request](sources/04-requests.tsv), [worker](sources/04-workers.tsv) and [phase](sources/04-phases.tsv) tables. A dash indicates an unavailable observation. Verify the historical checks before comparing a later deployment.
