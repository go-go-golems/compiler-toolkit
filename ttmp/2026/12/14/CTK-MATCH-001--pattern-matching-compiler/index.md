---
Title: Pattern matching compiler
Ticket: CTK-MATCH-001
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/elixir/src/compiler.ts
      Note: Implementation boundary discussed in the guide
    - Path: repo://apps/minikanren/src/ground.ts
      Note: Implementation boundary discussed in the guide
    - Path: repo://packages/toolkit/src/docs.ts
      Note: Implementation boundary discussed in the guide
    - Path: repo://packages/toolkit/src/stages.ts
      Note: Implementation boundary discussed in the guide
ExternalSources: []
Summary: "Check coverage and compile ordered pattern matrices."
LastUpdated: 2026-12-14T18:04:06.994818283-05:00
WhatFor: "Plan and review the implementation."
WhenToUse: "During design, implementation and qualification."
---

# Pattern matching compiler

[Read the implementation guide](design-doc/01-check-coverage-and-compile-ordered-pattern-matrices.md) · [Tasks](tasks.md) · [Diary](log/01-investigation-diary.md) · [Changelog](changelog.md)

## Baseline

The guide targets merged main `a2ec1af`. Implementation and qualification remain open. Testing y before x used six comparisons instead of eight. All four results agree. This comparison excludes guard costs.

## Evidence

[Calculation](scripts/probe.mjs) · [Observed output](sources/probe.txt) · [Shared Gate setup](../CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/gate/85-studies.ts)

OK: uploaded CTK-MATCH-001 Pattern matching compiler.pdf -> /ai/2026/12/14/Compiler-Toolkit

## Related work

- [CTK-ARCH-005 — Qualification and post-refactoring architecture review](../CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/index.md)
- [CTK-HM-001 — Hindley-Milner language](../CTK-HM-001--hindley-milner-language/index.md)
- [CTK-DATALOG-001 — Incremental Datalog](../CTK-DATALOG-001--incremental-datalog/index.md)
