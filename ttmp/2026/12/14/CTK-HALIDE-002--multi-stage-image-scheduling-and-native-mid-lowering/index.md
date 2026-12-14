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
- [Earlier study](../13/CTK-HALIDE-001--halide-algorithm-and-schedule-separation/index.md)
- [Application](../../../../../apps/halide/README.md)
