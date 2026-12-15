---
Title: Common Lisp numeric tower and arithmetic
Ticket: CTK-CL-014
Status: complete
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Unify exact and inexact arithmetic, float formats and complex operations. Test coercion, rounding and mathematical functions against a reference.
LastUpdated: 2026-12-15T12:26:18.919768239-05:00
WhatFor: Unify exact and inexact arithmetic, float formats and complex operations. Test coercion, rounding and mathematical functions against a reference.
WhenToUse: Read before planning or changing this subsystem.
---

# Common Lisp numeric tower and arithmetic

[Design and implementation guide](design-doc/01-computing-with-exact-real-and-complex-numbers-in-a-live-lisp-runtime.md) · [Work list](tasks.md) · [Diary](log/01-implementation-diary.md) · [Changes](changelog.md)

Part of [CTK-CL-ROADMAP](../../14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/index.md). Unify exact and inexact arithmetic, float formats and complex operations. Test coercion, rounding and mathematical functions against a reference.

## Implementation at 2095bf3

Use the measured section of the guide for the final arithmetic contract. [Reference coverage](reference/01-exact-numeric-observations-and-reviewed-ansi-matrix.md) gives the identities and exclusions. [Gate r6969](sources/n14-replay.txt) and [checkpoint r6985](sources/n14-checkpoint.txt) passed all requested items. The [paired CPU 15 measurements](sources/timing.csv) compare ordinary floating-point calculation before and after narrowing the exactness check. Run `bash ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/scripts/05-replay.sh` from the repository root when the listed Gate configurations are unlinked.

The measured reMarkable guide is `CTK-CL-014 Numeric tower - measured edition.pdf`. The project article is `Projects/2026/12/15/PROJECT REPORT - CTK-CL-014 - Exact and floating arithmetic in a Common Lisp compiler.md` in go-go-parc, commit `3f08eab`. The open accuracy questions are documented in the guide and the complex arithmetic diary.
