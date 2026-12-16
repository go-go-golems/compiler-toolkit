---
Title: Common Lisp object system and generic dispatch
Ticket: CTK-CL-015
Status: complete
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Implement classes and instances, method dispatch with combinations, class redefinition and integration of condition classes.
LastUpdated: 2026-12-15T20:03:07.528801687-05:00
WhatFor: Implement classes and instances, method dispatch with combinations, class redefinition and integration of condition classes.
WhenToUse: Read before planning or changing this subsystem.
---

# Common Lisp object system and generic dispatch

[Design and implementation guide](design-doc/01-implementing-classes-generic-functions-and-method-combination.md) · [Work list](tasks.md) · [Diary](log/01-implementation-diary.md) · [Changes](changelog.md)

Part of [CTK-CL-ROADMAP](../../14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/index.md). Implement classes and instances, method dispatch with combinations, class redefinition and integration of condition classes.

## Results

Read the [compiler and program comparison](analysis/01-ctk-and-sbcl-compiler-and-program-benchmark-report.md) for the paired SBCL measurements and the [registration ledger](sources/42-coverage.tsv) for exact counts by chapter. [Checkpoint r7401](sources/cl15-r7401.txt) passed 286 items and [campaign r7407](sources/cl15-r7407.txt) passed 79. The standard object cohort has 805 comparable results. The complete historical union has 15,040 of 21,829 registrations.

The parallel investigations have their own diaries for [method execution](log/03-generic-dispatch-and-effective-methods-diary.md), [layout and instance updates](log/04-standard-class-layout-and-instance-maintenance-diary.md) and [conformance](log/05-object-chapter-conformance-diary.md).

The [project report](https://github.com/go-go-golems/go-go-parc/blob/12f8e20/Projects/2026/12/15/PROJECT%20REPORT%20-%20CTK-CL-015%20-%20Class%20Identity%20and%20Effective%20Methods%20in%20a%20Live%20Common%20Lisp%20Compiler.md) explains representation, calling conventions, method lifetime, file ordering and the measured results. Its vault commit is `12f8e20`.
