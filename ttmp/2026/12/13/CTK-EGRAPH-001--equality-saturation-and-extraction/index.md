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

Start with [Optimizing expressions with equality saturation](./design-doc/01-optimizing-expressions-with-equality-saturation.md). The research design is ready for implementation. Greedy strength reduction first left two shifts. Factoring first left one. Both returned 42. The public toolkit has no installed tk.std.saturate.

## Parent research program

[CTK-REPRO-001 · Compiler research reproductions](../CTK-REPRO-001--compiler-research-reproductions/index.md)

## Working material

- [Reading notes](sources/01-reading.md) and [probe output](sources/probe.txt)
- [Reproducible experiment](scripts/01-probe.mjs)
- [Research diary](log/01-research-diary.md)
- [Tasks](tasks.md) and [change history](changelog.md)
