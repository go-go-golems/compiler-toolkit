---
Title: Control flow transformations with exceptional successors
Ticket: CTK-048
Status: complete
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T16:17:10.358852625-05:00
WhatFor: ""
WhenToUse: ""
---

# Control flow transformations with exceptional successors

Protected literal chains now keep the original handler and normal continuation on a guard miss. The native differential verifies getter effects and cleanup.

- [Implementation report](design-doc/02-splitting-a-protected-comparison-while-preserving-its-handler.md)
- [Design and analysis](design-doc/01-preserving-handler-edges-during-a-block-split.md)
- [Diary](log/01-diary.md)
- [Tasks](tasks.md) and [changelog](changelog.md)

See the [CTK-046 audit](../CTK-046--mid-responsibility-and-dependency-audit/design-doc/02-how-much-of-compiler-toolkit-depends-on-mid.md) for the supporting evidence.
