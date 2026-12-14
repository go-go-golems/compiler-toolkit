---
Title: Compile quoted lists and cons cells in Common Lisp
Ticket: CTK-CL-005
Status: complete
Topics:
    - testing
    - backend
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Compile list data and measure the effect across the ANSI suite.
LastUpdated: 2026-12-13T22:57:32.097341974-05:00
WhatFor: Measure immutable list support in the Common Lisp frontend.
WhenToUse: Reviewing CTK-CL-005.
---

# Compile quoted lists and cons cells in Common Lisp

The [baseline report](../CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/reference/01-measuring-common-lisp-source-coverage-across-the-ansi-registry.md) identifies list data as the most frequent language feature among blocked original expressions. See the [design](design-doc/01-cons-cells-and-quoted-data-in-mid.md), [diary](log/01-common-lisp-cons-cells-diary.md), [tasks](tasks.md) and [changelog](changelog.md).

The [technical report](reference/01-compiling-immutable-common-lisp-lists-to-mid.md) covers cell representation, evaluation order, identity and the coverage measurement. The [per-name ledger](sources/inventory.tsv), [summary](sources/summary.json) and [transitions](sources/transitions.json) accompany the [local checkpoint](sources/inventory-checkpoint.txt). All prior 146 expressions remain verified, 86 newly verified originals bring the total to 232, and 17 further originals match with specialized helper definitions. See [remote checkpoint submission](sources/remote-submission.txt) for the dual-host request.

[Verified source forms and reference links](../CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/sources/cl-reference.md) · [Final two-host results](../CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/sources/cl-r5668.txt) · [Updated list coverage](../CTK-CL-005--compile-quoted-lists-and-cons-cells-in-common-lisp/sources/transitions.json)
