---
Title: Qualification and post-refactoring architecture review
Ticket: CTK-ARCH-005
Status: complete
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
Summary: Close the Gate failures and review the compiler core.
LastUpdated: 2026-12-14T19:37:03.326009524-05:00
WhatFor: Plan and review the implementation.
WhenToUse: During design, implementation and qualification.
---

# Qualification and post-refactoring architecture review

[Read the implementation guide](design-doc/01-close-the-gate-failures-and-review-the-compiler-core.md) · [Tasks](tasks.md) · [Diary](log/01-investigation-diary.md) · [Changelog](changelog.md)

## Results

Start with the [post-refactoring review](reference/01-post-refactoring-audit-and-qualification-results.md) and [six-compiler checkpoint](sources/clients.log). The three private workspaces are implemented. The HM [slot allocator](../../../../../apps/hm/examples/allocate.ts) exercises all three compilers on the same program.

Two defects were reproduced and fixed. `34cd031` lets the test lister deliver buffered output and `1f9014f` preserves stage identity when a computation changes. [The manifest evidence](sources/diff.txt) accounts for the missing cases. The [complete JS rerun](sources/js-final.log) passed all 444 items and matched the reference case totals. The unchanged [GC stress suite](sources/stress.log) passed on both hosts after the original timeout.

## Evidence

[Calculation](scripts/probe.mjs) · [Observed output](sources/probe.txt) · [Shared Gate setup](../CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/gate/85-studies.ts)

OK: uploaded CTK-ARCH-005 Qualification and architecture review.pdf -> /ai/2026/12/14/Compiler-Toolkit

## Related work

- [CTK-HM-001 — Hindley-Milner language](../CTK-HM-001--hindley-milner-language/index.md)
- [CTK-DATALOG-001 — Incremental Datalog](../CTK-DATALOG-001--incremental-datalog/index.md)
- [CTK-MATCH-001 — Pattern matching compiler](../CTK-MATCH-001--pattern-matching-compiler/index.md)
