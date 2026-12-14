---
Title: Compiler research reproductions
Ticket: CTK-REPRO-001
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Which compiler abstractions survive a change of architecture?"
LastUpdated: 2026-12-13T20:42:52.793400362-05:00
WhatFor: "Design and evaluate the compiler reproduction."
WhenToUse: "Before implementing or reviewing this study."
---

# Compiler research reproductions

Which compiler abstractions survive a change of architecture?

Start with [Research program and coverage matrix](./design-doc/01-research-program-and-coverage-matrix.md). The research design is ready for implementation. The pinned table has 1,240 unique passing events from 1,106 enclosing forms. Six consecutive observations share form 1099.

## Child tickets in reading order

1. [CTK-AUTOMATA-001 · Automata and deterministic execution](../CTK-AUTOMATA-001--automata-and-deterministic-execution/index.md)
2. [CTK-NANOPASS-001 · Nanopass Scheme compilation](../CTK-NANOPASS-001--nanopass-scheme-compilation/index.md)
3. [CTK-MK-001 · Hosted miniKanren optimization](../CTK-MK-001--hosted-minikanren-optimization/index.md)
4. [CTK-HALIDE-001 · Halide algorithm and schedule separation](../CTK-HALIDE-001--halide-algorithm-and-schedule-separation/index.md)
5. [CTK-EGRAPH-001 · Equality saturation and extraction](../CTK-EGRAPH-001--equality-saturation-and-extraction/index.md)

## Working material

- [Reading notes](sources/01-reading.md) and [probe output](sources/probe.txt)
- [Reproducible experiment](scripts/01-probe.mjs)
- [Research diary](log/01-research-diary.md)
- [Tasks](tasks.md) and [change history](changelog.md)
