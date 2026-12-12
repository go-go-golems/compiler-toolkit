---
Title: Effect and dataflow contracts for speculation
Ticket: CTK-049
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
LastUpdated: 2026-12-12T15:32:01.752581235-05:00
WhatFor: ""
WhenToUse: ""
---

# Effect and dataflow contracts for speculation

Compare a returning slow path and a terminal bailout in two concrete transformations. Design only. Use the existing excluded keyed load as the negative case before changing any effect contract.

- [Design and analysis](design-doc/01-which-facts-survive-the-slow-path.md)
- [Diary](log/01-diary.md)
- [Tasks](tasks.md) and [changelog](changelog.md)

See the [CTK-046 audit](../CTK-046--mid-responsibility-and-dependency-audit/design-doc/02-how-much-of-compiler-toolkit-depends-on-mid.md) for the supporting evidence.
