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

## Verified implementation

The checked and specialized plans share suspended search (`9a80421`) and use separate access paths (`96cedf6`). The [workspace API](../../../../../apps/minikanren/README.md) shows how to request a bounded prefix.

- [Gate r5997](sources/gate-r5997.txt) passed all 25 focused items, with 50 tests per mode on each architecture.
- [Circuit measurements](sources/network.jsons) record both strategies through all 4,092 first-circuit itineraries. Run [the comparison](scripts/02-network.mjs) with Node and `--conditions=ctk-source`.
- [Reference generator](scripts/03-reference.rkt) and [launcher](scripts/04-reference.sh) produce the [recursive fixture](../../../../../apps/minikanren/test/recursive.json).
- [Control depth](sources/depth.jsonl) records an unproductive tail-call search with a dispatch budget selected by [a host stack probe](scripts/05-depth.mjs).
