---
Title: Nanopass Scheme compilation
Ticket: CTK-NANOPASS-001
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Can the production Scheme front end support small, separately checkable transformations?"
LastUpdated: 2026-12-13T20:43:33.671811797-05:00
WhatFor: "Design and evaluate the compiler reproduction."
WhenToUse: "Before implementing or reviewing this study."
---

# Nanopass Scheme compilation

Can the production Scheme front end support small, separately checkable transformations?

Start with [Building a Scheme compiler in small passes](./design-doc/01-building-a-scheme-compiler-in-small-passes.md). The research design is ready for implementation. The sample expanded to 58 procedures. Procedure 0 captured x directly and %wide-+ through a cell.

## Parent research program

[CTK-REPRO-001 · Compiler research reproductions](../CTK-REPRO-001--compiler-research-reproductions/index.md)

## Working material

- [Reading notes](sources/01-reading.md) and [probe output](sources/probe.txt)
- [Reproducible experiment](scripts/01-probe.mjs)
- [Research diary](log/01-research-diary.md)
- [Tasks](tasks.md) and [change history](changelog.md)
