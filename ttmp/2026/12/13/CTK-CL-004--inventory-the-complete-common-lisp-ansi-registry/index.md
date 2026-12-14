---
Title: Inventory the complete Common Lisp ANSI registry
Ticket: CTK-CL-004
Status: complete
Topics:
    - testing
    - backend
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Account for every registered ANSI body, preserve source provenance, and measure missing capabilities.
LastUpdated: 2026-12-13T22:57:30.547186592-05:00
WhatFor: Choose the next Common Lisp compiler work from reproducible observations.
WhenToUse: Running or extending the full pinned inventory.
---

# Inventory the complete Common Lisp ANSI registry

The [design](design-doc/01-classifying-registered-bodies-and-original-ansi-expressions.md) defines the inventory population and evidence rules. Review the [diary](log/01-ansi-inventory-diary.md), [tasks](tasks.md) and [changelog](changelog.md) before resuming. This ticket uses the [existing registry](../CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/scripts/registry.lisp) and the [source compiler](../../../../../apps/common-lisp/README.md).

The [technical report](reference/01-measuring-common-lisp-source-coverage-across-the-ansi-registry.md) explains the method and includes replay commands. See [summary](sources/summary.json), [name-by-name inventory](sources/inventory.tsv) and [checkpoint](sources/inventory-checkpoint.txt). CTK-CL-005 extends list operations after the measured baseline at `f180a1d`.

[Verified source forms and reference links](../CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/sources/cl-reference.md) · [Final two-host results](../CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/sources/cl-r5668.txt) · [Updated list coverage](../CTK-CL-005--compile-quoted-lists-and-cons-cells-in-common-lisp/sources/transitions.json)
