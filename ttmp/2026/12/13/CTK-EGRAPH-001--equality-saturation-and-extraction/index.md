---
Title: Equality saturation and extraction
Ticket: CTK-EGRAPH-001
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Can a global equivalence search expose a cheaper term than greedy rewriting?"
LastUpdated: 2026-12-13T20:43:37.839858336-05:00
WhatFor: "Design and evaluate the compiler reproduction."
WhenToUse: "Before implementing or reviewing this study."
---

# Equality saturation and extraction

Can a global equivalence search expose a cheaper term than greedy rewriting?

Start with [Optimizing expressions with equality saturation](./design-doc/01-optimizing-expressions-with-equality-saturation.md). The private [e-graph workspace](../../../../../apps/egraph/README.md) implements the study. Joint greedy rewriting, equality saturation and Rust egg tied at 57 tree nodes across 17 fixtures. Greedy strength reduction first left two shifts. Factoring first left one. Both returned 42. The public toolkit has no installed tk.std.saturate.

## Expanded checkpoint

[Gate r5676](../CTK-REPRO-001--compiler-research-reproductions/sources/gate-r5676.txt) passed 16 tests per mode on both x64 and Arm64 for this application and the x64 typecheck. Earlier verdicts in this ticket refer to the indicated historical revisions.

## Parent research program

[CTK-REPRO-001 · Compiler research reproductions](../CTK-REPRO-001--compiler-research-reproductions/index.md)

## Working material

- [Sparse bilinear optimizer](../../../../../apps/egraph/examples/bilinear.ts), [measurement script](scripts/05-bilinear.mjs) and [126 generated supports](sources/bilinear.tsv)

- [Implementation diary](log/02-equality-saturation-implementation-diary.md) and [measurements](sources/comparison.tsv)
- [Rust fixture generator](scripts/02-egg/src/main.rs), [wrapper](scripts/03-fixtures.sh) and [cost report script](scripts/04-costs.mjs)

- [Reading notes](sources/01-reading.md) and [probe output](sources/probe.txt)
- [Reproducible experiment](scripts/01-probe.mjs)
- [Research diary](log/01-research-diary.md)
- [Tasks](tasks.md) and [change history](changelog.md)
