---
Title: Common Lisp standard library and bootstrap
Ticket: CTK-CL-014D
Status: complete
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Complete the library layer with Lisp source, iteration and binding macros, list and tree algorithms and a reproducible bootstrap.
LastUpdated: 2026-12-15T16:18:03.795240485-05:00
WhatFor: Complete the library layer with Lisp source, iteration and binding macros, list and tree algorithms and a reproducible bootstrap.
WhenToUse: Read before planning or changing this subsystem.
---

# Common Lisp standard library and bootstrap

[Design and implementation guide](design-doc/01-building-a-common-lisp-library-in-the-language-it-serves.md) · [Work list](tasks.md) · [Diary](log/01-implementation-diary.md) · [Changes](changelog.md)

Part of [CTK-CL-ROADMAP](../../14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/index.md). Complete the library layer with Lisp source, iteration and binding macros, list and tree algorithms and a reproducible bootstrap.

## Result

The integrated implementation through `995fe07` passed [r7240](sources/d14-checkpoint.txt) and [r7247](sources/d14-all-wait.txt). The [reviewed union](sources/40-coverage.tsv) gained 5,187 distinct identities, including 1,186 generated structure cases. [Startup through first use](sources/cl-library-graph.csv) preserves the costs of preparation and of later links separately. The guide's final section describes the implemented interfaces.

The published project report is `Projects/2026/12/15/PROJECT REPORT - CTK-CL-014D - Bootstrapping a Common Lisp Library with Relocatable Compiler Stages.md` in go-go-parc, commit `f9c239d`. The final tablet edition is `CTK-CL-014D Final guide with linked stages and qualification` in `/ai/2026/12/15/Compiler-Toolkit/Common-Lisp`.
