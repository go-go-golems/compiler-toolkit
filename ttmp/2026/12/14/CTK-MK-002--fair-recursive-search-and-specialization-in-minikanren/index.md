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

## Isolated timing on uu

The [search script](scripts/20-timing.mjs) ran inside the [joint timing request](https://github.com/go-go-golems/compiler-toolkit/blob/4dfdb5b9ed3f17748a4551a2fcce512fa063317a/ttmp/2026/12/14/CTK-HALIDE-002--multi-stage-image-scheduling-and-native-mid-lowering/index.md). Gate `r6011` measured the implementation on `a6cc069`. The [raw rows](https://github.com/go-go-golems/compiler-toolkit/blob/4dfdb5b9ed3f17748a4551a2fcce512fa063317a/ttmp/2026/12/14/CTK-HALIDE-002--multi-stage-image-scheduling-and-native-mid-lowering/sources/depth-a6cc069.jsonl) include the ordered tuple digests and work counts. The workload enumerates all prefixes through one circuit of the ten-interchange network. A route includes the entire list of stops. Comparing only destinations would overlook different derivations.

| Plan | Candidate rows | Occurs checks | Peak pending | First run (ms) | Second run (ms) |
|---|---:|---:|---:|---:|---:|
| Checked | 245,480 | 16,366 | 1,026 | 137.57 | 85.11 |
| Specialized | 8,183 | 4,091 | 1,025 | 89.30 | 77.68 |

All four runs returned the same 4,092 answers in the same order. The intervals include execution and reification. They exclude compilation and digest calculation. The process ran checked, specialized, specialized and checked. Warmup affects the timings. The work counts provide the more direct result. Specialization removed about 97% of candidate visits while the pending frontier stayed nearly unchanged. An indexed lookup can reduce work inside each branch without bounding how many suspended branches the query creates.

## Combined verification

[Checkpoint r6013](https://github.com/go-go-golems/compiler-toolkit/blob/4dfdb5b9ed3f17748a4551a2fcce512fa063317a/ttmp/2026/12/14/CTK-HALIDE-002--multi-stage-image-scheduling-and-native-mid-lowering/sources/gate-r6013.txt) passed all 942 items across 68 demands in 44 minutes 32 seconds. The scheduler ran 929 items and reused 13. Both x64 and Arm64 ran 16 Halide and 50 miniKanren tests per check mode, with no skips in either application. The x64 typechecks passed. Gate also ran its own updated planner tests. The branch is `ctk-depth/integration`, based on `2543d3b`. Implementation and Gate configuration match `a6cc069`.
