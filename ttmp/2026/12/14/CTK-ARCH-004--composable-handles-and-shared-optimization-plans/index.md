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
