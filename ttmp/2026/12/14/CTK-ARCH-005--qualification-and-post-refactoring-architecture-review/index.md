---
Title: Qualification and post-refactoring architecture review
Ticket: CTK-ARCH-005
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/test/stress/gc-helpers.ts
      Note: Implementation boundary discussed in the guide
    - Path: repo://packages/toolkit/src/plan.ts
      Note: Implementation boundary discussed in the guide
    - Path: repo://tools/gate/records.ts
      Note: Implementation boundary discussed in the guide
    - Path: repo://tools/gate/src/verdict.ts
      Note: Implementation boundary discussed in the guide
ExternalSources: []
Summary: "Close the Gate failures and review the compiler core."
LastUpdated: 2026-12-14T18:03:49.561575869-05:00
WhatFor: "Plan and review the implementation."
WhenToUse: "During design, implementation and qualification."
---

# Qualification and post-refactoring architecture review

[Read the implementation guide](design-doc/01-close-the-gate-failures-and-review-the-compiler-core.md) · [Tasks](tasks.md) · [Diary](log/01-investigation-diary.md) · [Changelog](changelog.md)

## Baseline

The guide targets merged main `a2ec1af`. Implementation and qualification remain open. The minimum shortfall is 35 per host. The isolated differences are 207 and 205. The native GC failure was a timeout. A cause for either issue remains to be established.

## Evidence

[Calculation](scripts/probe.mjs) · [Observed output](sources/probe.txt) · [Shared Gate setup](../CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/gate/85-studies.ts)

OK: uploaded CTK-ARCH-005 Qualification and architecture review.pdf -> /ai/2026/12/14/Compiler-Toolkit

## Related work

- [CTK-HM-001 — Hindley-Milner language](../CTK-HM-001--hindley-milner-language/index.md)
- [CTK-DATALOG-001 — Incremental Datalog](../CTK-DATALOG-001--incremental-datalog/index.md)
- [CTK-MATCH-001 — Pattern matching compiler](../CTK-MATCH-001--pattern-matching-compiler/index.md)
