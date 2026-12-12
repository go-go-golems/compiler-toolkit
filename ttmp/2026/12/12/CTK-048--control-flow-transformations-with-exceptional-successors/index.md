---
Title: Control flow transformations with exceptional successors
Ticket: CTK-048
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T15:31:54.66805261-05:00
WhatFor: ""
WhenToUse: ""
---

# Control flow transformations with exceptional successors

Investigate a split around a guarded operation with normal and exceptional exits. Design only. Start with the original protected terminator when a valuable operation actually requires a protected split.

- [Design and analysis](design-doc/01-preserving-handler-edges-during-a-block-split.md)
- [Diary](log/01-diary.md)
- [Tasks](tasks.md) and [changelog](changelog.md)

See the [CTK-046 audit](../CTK-046--mid-responsibility-and-dependency-audit/design-doc/02-how-much-of-compiler-toolkit-depends-on-mid.md) for the supporting evidence.
