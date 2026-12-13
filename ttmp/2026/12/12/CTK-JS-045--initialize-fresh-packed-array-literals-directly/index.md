---
Title: Initialize fresh packed array literals directly
Ticket: CTK-JS-045
Status: complete
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/12/CTK-JS-045--initialize-fresh-packed-array-literals-directly/design-doc/02-initializing-javascript-array-literals-without-repeated-property-definitions.md
      Note: Full report also published to go-go-parc
ExternalSources: []
Summary: Optimize the computed array literal that builds a React key path.
LastUpdated: 2026-12-12T20:37:51.554328882-05:00
WhatFor: ""
WhenToUse: ""
---

# Initialize fresh packed array literals directly

The implementation specializes a fresh packed array before keyed definitions lose their construction context.

- [Design and validation plan](design-doc/01-lower-computed-array-elements-without-redundant-definitions.md)
- [Implementation diary](log/01-diary.md)
- [Evidence](sources/) and [tasks](tasks.md)

[Detailed project report](design-doc/02-initializing-javascript-array-literals-without-repeated-property-definitions.md) · [Measured native costs](sources/count.json)
