---
Title: Automata and deterministic execution
Ticket: CTK-AUTOMATA-001
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Can a labeled transition system use toolkit graph algorithms without losing its alphabet?"
LastUpdated: 2026-12-13T20:43:32.005858671-05:00
WhatFor: "Design and evaluate the compiler reproduction."
WhenToUse: "Before implementing or reviewing this study."
---

# Automata and deterministic execution

Can a labeled transition system use toolkit graph algorithms without losing its alphabet?

Start with [Compiling regular languages to state machines](./design-doc/01-compiling-regular-languages-to-state-machines.md). The [automata workspace](../../../../../apps/automata/README.md) passed Gate r5580 on both architectures. Exchanging transition labels preserved reverse postorder [0,1,2] but reversed the answers for ab and ba.

Added the public lexer API, priority-preserving minimization, complete two-level grammar and byte-history checks in `0bd2c03`.

## Parent research program

[CTK-REPRO-001 · Compiler research reproductions](../CTK-REPRO-001--compiler-research-reproductions/index.md)

## Working material

- [Implementation diary](log/02-implementation-diary.md)
- [Reading notes](sources/01-reading.md) and [probe output](sources/probe.txt)
- [Reproducible experiment](scripts/01-probe.mjs)
- [Research diary](log/01-research-diary.md)
- [Tasks](tasks.md) and [change history](changelog.md)
