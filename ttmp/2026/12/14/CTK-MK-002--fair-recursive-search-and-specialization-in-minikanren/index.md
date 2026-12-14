---
Title: Fair recursive search and specialization in miniKanren
Ticket: CTK-MK-002
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Compile finite subprograms for recursive relations and preserve specialization with fair search."
LastUpdated: 2026-12-14T00:38:02.525954326-05:00
WhatFor: "Implement and review recursive calls, suspension and indexed execution."
WhenToUse: "Before editing the miniKanren compiler or interpreting bounded results."
---

# Fair recursive search and specialization in miniKanren

This ticket extends the relational compiler from finite rule expansion to fair execution of recursive queries. The [intern guide](design-doc/01-compiling-recursive-relations-and-scheduling-fair-search.md) traces a cyclic network through lowering, scheduling and dataflow. [The previous study](../../13/CTK-MK-001--hosted-minikanren-optimization/index.md) supplies the finite implementation and its Racket baseline.

- [Investigation diary](log/01-implementation-diary.md)
- [Baseline probe](scripts/01-baseline.mjs) and [measured output](sources/baseline.txt)
- [Implementation tasks](tasks.md) and [changelog](changelog.md)
