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

Start with [Compiling relational goals with safe specialization](./design-doc/01-compiling-relational-goals-with-safe-specialization.md). The [implemented compiler](../../../../../apps/minikanren/README.md) expands nonrecursive relations and specializes finite-tree unification. [Gate r5588](sources/gate-r5588.txt) passed 23 tests in each check mode on x64 and arm64, including comparisons with 14 hosted miniKanren cases. The open-tail control identifies queries where specialization leaves all dynamic checks in place.

## On-call rotation

[The three-week compiler example](../../../../../apps/minikanren/examples/roster.ts) uses a shared index for each of three physical fact tables. The [complete comparison](sources/roster.csv) covers one, two and three weeks. The largest horizon has 23,808 feasible rosters. Both CTK plans matched [Racket and direct enumeration](scripts/07-roster-reference.py). The [expanded local Gate run](sources/roster-gate.txt) passed 31 checks per mode and typechecking.

## Expanded checkpoint

[Gate r5676](../CTK-REPRO-001--compiler-research-reproductions/sources/gate-r5676.txt) passed 31 tests per mode on both x64 and Arm64 for this application and the x64 typecheck. Earlier verdicts in this ticket refer to the indicated historical revisions.

## Parent research program

[CTK-REPRO-001 · Compiler research reproductions](../CTK-REPRO-001--compiler-research-reproductions/index.md)

## Working material

- [Reading notes](sources/01-reading.md) and [probe output](sources/probe.txt)
- [Reproducible experiment](scripts/01-probe.mjs)
- [Research diary](log/01-research-diary.md) and [implementation diary](log/02-implementation-diary.md)
- [Racket fixture generator](scripts/03-fixtures.rkt) and [pinned checkout script](scripts/02-reference.sh)
- [Work counters](sources/work.csv) and [example output](sources/example.txt)
- [Tasks](tasks.md) and [change history](changelog.md)
