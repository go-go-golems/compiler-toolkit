---
Title: Halide algorithm and schedule separation
Ticket: CTK-HALIDE-001
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "What changes when only the lifetime and placement of a producer change?"
LastUpdated: 2026-12-13T20:43:36.223293392-05:00
WhatFor: "Design and evaluate the compiler reproduction."
WhenToUse: "Before implementing or reviewing this study."
---

# Halide algorithm and schedule separation

What changes when only the lifetime and placement of a producer change?

Start with [Scheduling a two stage image pipeline](./design-doc/01-scheduling-a-two-stage-image-pipeline.md). The [image workspace](../../../../../apps/halide/README.md) passed Gate r5601 on both architectures. Inline, root and strip produced 27, 15 and 21 modeled evaluations. The checked domain was computed once for three plans.

Added signed coefficient kernels, four placements, external fixtures and the 65,280-output Sobel case in `78446f8`.

## Expanded checkpoint

[Gate r5676](../CTK-REPRO-001--compiler-research-reproductions/sources/gate-r5676.txt) passed 7 tests per mode on both x64 and Arm64 for this application and the x64 typecheck. Earlier verdicts in this ticket refer to the indicated historical revisions.

## Parent research program

[CTK-REPRO-001 · Compiler research reproductions](../CTK-REPRO-001--compiler-research-reproductions/index.md)

## Working material

- [Implementation diary](log/02-implementation-diary.md)
- [Reading notes](sources/01-reading.md) and [probe output](sources/probe.txt)
- [Reproducible experiment](scripts/01-probe.mjs)
- [Research diary](log/01-research-diary.md)
- [Tasks](tasks.md) and [change history](changelog.md)
