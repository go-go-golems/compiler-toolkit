---
Title: Composable handles and shared optimization plans
Ticket: CTK-ARCH-004
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Unify typed component lookup, optimization plan editing, execution and replay across IRs."
LastUpdated: 2026-12-14T13:44:08.897719464-05:00
WhatFor: "Review and reproduce the compiler API migration."
WhenToUse: "When editing a compiler graph, pipeline or backend preparation schedule."
---

# Composable handles and shared optimization plans

[Design and implementation guide](design-doc/01-typed-collections-and-editable-plans-across-compiler-irs.md) · [Diary](log/01-implementation-diary.md) · [Tasks](tasks.md) · [Changelog](changelog.md)

This work follows [CTK-ARCH-003](../CTK-ARCH-003--composable-compiler-architecture/index.md) on `ctk-arch/integration`. The starting revision is `e592c86`. The goal is to edit a repeated transformation in one place, preserve the compiler's semantic obligations and use the same component vocabulary across languages.

## Qualification addendum

[The original checkpoint r6549](sources/final.log) failed both JavaScript mode minima even though the 4,801 required item results comprised 4,674 passes and 127 allowed failures. The [isolated rerun r6620](../CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/sources/records.jsonl) passed 444 items. Its totals were 772 checks off and 665 on for uu, 770 off and 663 on for bling.

[CTK-ARCH-005](../CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/reference/01-post-refactoring-audit-and-qualification-results.md) retrieved the original demand records. Each r6549 demand contained exactly 171 of 222 filenames. The missing checks-on suffix accounts for every missing case. The [regression](../../../../../tools/gate/test/node-tests.test.ts) controls stdout buffering in a subprocess. Commit `34cd031` repaired completion of the listing. These follow-up results leave the historical failure intact.
