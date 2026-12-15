---
Title: Common Lisp symbols packages hash tables and types
Ticket: CTK-CL-014B
Status: complete
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Support package creation and changes from Lisp, a coherent type algebra, hash tables and remaining symbol operations.
LastUpdated: 2026-12-15T13:48:24.775744623-05:00
WhatFor: Support package creation and changes from Lisp, a coherent type algebra, hash tables and remaining symbol operations.
WhenToUse: Read before planning or changing this subsystem.
---

# Common Lisp symbols packages hash tables and types

[Design and implementation guide](design-doc/01-implementing-package-identity-hashing-and-type-relations.md) · [Work list](tasks.md) · [Diary](log/01-implementation-diary.md) · [Changes](changelog.md)

Part of [CTK-CL-ROADMAP](../../14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/index.md). Support package creation and changes from Lisp, a coherent type algebra, hash tables and remaining symbol operations.

## Evidence

The [reference audit](reference/01-auditing-symbol-package-hash-and-type-observations.md) explains how the paired total reached 7,652, including the 978 standard symbol checks. The [package](log/03-packages-and-symbols-implementation-diary.md), [type](log/04-type-algebra-and-lexical-expansion-diary.md) and [table](log/05-hash-table-identity-and-storage-diary.md) diaries record the focused implementations. Gate requests [r7033](sources/b14-all.txt) and [r7068](sources/b14-checkpoint-2.txt) cover the combined archive and cross-host checkpoint.
