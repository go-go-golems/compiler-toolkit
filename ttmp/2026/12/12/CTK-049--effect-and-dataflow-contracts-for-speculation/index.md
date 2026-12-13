---
Title: Effect and dataflow contracts for speculation
Ticket: CTK-049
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
LastUpdated: 2026-12-12T16:17:17.087197603-05:00
WhatFor: ""
WhenToUse: ""
---

# Effect and dataflow contracts for speculation

Keyed lowering and load elimination now share a bailout decision. Two late projections check the original heap effect before introducing a returning call.

- [Implementation report](design-doc/02-which-heap-facts-survive-a-returning-miss.md)
- [Design and analysis](design-doc/01-which-facts-survive-the-slow-path.md)
- [Diary](log/01-diary.md)
- [Tasks](tasks.md) and [changelog](changelog.md)

See the [CTK-046 audit](../CTK-046--mid-responsibility-and-dependency-audit/design-doc/02-how-much-of-compiler-toolkit-depends-on-mid.md) for the supporting evidence.
