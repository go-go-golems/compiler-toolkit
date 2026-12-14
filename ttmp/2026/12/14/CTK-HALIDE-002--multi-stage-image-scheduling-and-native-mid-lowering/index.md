---
Title: Multi-stage image scheduling and native Mid lowering
Ticket: CTK-HALIDE-002
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Shared image producers, memory bounds and native CPU lowering"
LastUpdated: 2026-12-14T00:38:01.658618127-05:00
WhatFor: "Understand and validate image scheduling"
WhenToUse: "When modifying an image stage or its execution order"
---

# Multi-stage image scheduling and native Mid lowering

Study how a compiler can share a filtered image between consumers, infer the union of their input rectangles and run the selected schedule on a native CPU.

Start with the [intern guide](design-doc/01-compiling-a-shared-image-pipeline-to-native-code.md). For implementation evidence read the [diary](log/01-image-compiler-implementation-diary.md), [tasks](tasks.md) and [change history](changelog.md).

- [Baseline probe](scripts/01-baseline.mjs) and [measured work and storage](sources/baseline.txt)
- [Earlier study](../../13/CTK-HALIDE-001--halide-algorithm-and-schedule-separation/index.md)
- [Application](../../../../../apps/halide/README.md)

## Implementation evidence

The checked image graph, plan and executor landed in `c05bfef`. Native execution uses the [WASI transfer and integration work](log/02-native-execution-and-integration-diary.md) and the Mid lowering in `e30404b` with corrections in `9abdcf6` and `9aec376`. The public README shows a complete native session.

The [Halide 21 generator](scripts/02-pipelines.py) realizes each independent CPU program and writes a [fixture](../../../../../apps/halide/test/pipelines.json) with logical definitions and input bytes. The 227 comparisons include all eight materialization subsets on each graph, all strip heights through one beyond the image height, root and rolling, plus explicit inline. Native checks exercise representative loop shapes separately.

The [work probe](scripts/03-work.mjs) records [stage counts, scratch bytes and emitted values](sources/work.json). On the 5 × 7 directional output, sharing P through a rolling window and inlining B and D took 30 scratch bytes and 45 evaluations of P. Root needed 300 bytes for the same work. Inlining all stages took 175 evaluations of P. These are logical counts and exclude host transfers.

[Focused Gate request r6007](sources/gate-r6007.txt) passed all 13 items on the implementation at `9aec376`. The typecheck ran on x64. Both x64 and Arm64 passed 16 tests with checks enabled and 16 with checks disabled. The coordinator records combined branch validation separately.
