---
Title: Hosted miniKanren optimization
Ticket: CTK-MK-001
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "When can a compiler omit a cycle check without dropping or inventing a solution?"
LastUpdated: 2026-12-13T20:43:34.922418756-05:00
WhatFor: "Design and evaluate the compiler reproduction."
WhenToUse: "Before implementing or reviewing this study."
---

# Hosted miniKanren optimization

When can a compiler omit a cycle check without dropping or inventing a solution?

Start with [Compiling relational goals with safe specialization](./design-doc/01-compiling-relational-goals-with-safe-specialization.md). The research design is ready for implementation. At the join, the Boolean fact was false with one binding arm and true with two binding arms.

## Parent research program

[CTK-REPRO-001 · Compiler research reproductions](../CTK-REPRO-001--compiler-research-reproductions/index.md)

## Working material

- [Reading notes](sources/01-reading.md) and [probe output](sources/probe.txt)
- [Reproducible experiment](scripts/01-probe.mjs)
- [Research diary](log/01-research-diary.md)
- [Tasks](tasks.md) and [change history](changelog.md)
