---
Title: Incremental Datalog
Ticket: CTK-DATALOG-001
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/minikanren/src/tables.ts
      Note: Implementation boundary discussed in the guide
    - Path: repo://apps/query/src/dpccp.ts
      Note: Implementation boundary discussed in the guide
    - Path: repo://apps/query/src/planner.ts
      Note: Implementation boundary discussed in the guide
    - Path: repo://packages/toolkit/src/std/graph.ts
      Note: Implementation boundary discussed in the guide
ExternalSources: []
Summary: "Compile recursive rules and maintain their results."
LastUpdated: 2026-12-14T18:04:00.003503905-05:00
WhatFor: "Plan and review the implementation."
WhenToUse: "During design, implementation and qualification."
---

# Incremental Datalog

[Read the implementation guide](design-doc/01-compile-recursive-rules-and-maintain-their-results.md) · [Tasks](tasks.md) · [Diary](log/01-investigation-diary.md) · [Changelog](changelog.md)

## Baseline

The guide targets merged main `a2ec1af`. Implementation and qualification remain open. The chain model needed six indexed probes instead of fourteen. Deletions require attention to cyclic self-support.

## Evidence

[Calculation](scripts/probe.mjs) · [Observed output](sources/probe.txt) · [Shared Gate setup](../CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/gate/85-studies.ts)

OK: uploaded CTK-DATALOG-001 Incremental Datalog.pdf -> /ai/2026/12/14/Compiler-Toolkit

## Related work

- [CTK-ARCH-005 — Qualification and post-refactoring architecture review](../CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/index.md)
- [CTK-HM-001 — Hindley-Milner language](../CTK-HM-001--hindley-milner-language/index.md)
- [CTK-MATCH-001 — Pattern matching compiler](../CTK-MATCH-001--pattern-matching-compiler/index.md)
