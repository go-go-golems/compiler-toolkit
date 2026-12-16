---
Title: Review Lisp expansion control and toolkit boundaries
Ticket: CTK-CL-RET3
Status: complete
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Review live expansion, lexical analysis, dynamic unwind and source provenance. Measure retention in an interactive session and remove unwarranted duplication at the toolkit boundary.
LastUpdated: 2026-12-15T11:28:51.317965842-05:00
WhatFor: Review live expansion, lexical analysis, dynamic unwind and source provenance. Measure retention in an interactive session and remove unwarranted duplication at the toolkit boundary.
WhenToUse: Read before planning or changing this subsystem.
---

# Review Lisp expansion control and toolkit boundaries

[Design and implementation guide](design-doc/01-reviewing-the-compiler-and-runtime-after-recovery-became-programmable.md) · [Work list](tasks.md) · [Diary](log/01-implementation-diary.md) · [Changes](changelog.md)

Part of [CTK-CL-ROADMAP](../../14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/index.md). Review live expansion, lexical analysis, dynamic unwind and source provenance. Measure retention in an interactive session and remove unwarranted duplication at the toolkit boundary.

## Outcome

The [measured review](design-doc/01-reviewing-the-compiler-and-runtime-after-recovery-became-programmable.md) documents the baseline, weak and strong lifetime rules, collector design, stage experiment, independent measurements and [cross-host checkpoint](sources/r3-tailnet.txt). Read the [ownership diary](log/01-implementation-diary.md) for the original failure during delayed compilation. The Obsidian article is `Projects/2026/12/15/PROJECT REPORT - CTK-CL-RET3 - Tracing symbol definitions and compiler metadata in a persistent Lisp heap.md` in go-go-parc commit `e9f85a3`.
