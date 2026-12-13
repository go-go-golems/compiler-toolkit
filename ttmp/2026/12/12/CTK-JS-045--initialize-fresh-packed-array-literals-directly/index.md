---
Title: Initialize fresh packed array literals directly
Ticket: CTK-JS-045
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Optimize the computed array literal that builds a React key path.
LastUpdated: 2026-12-12T20:24:50.019439991-05:00
WhatFor: ""
WhenToUse: ""
---

# Initialize fresh packed array literals directly

The implementation specializes a fresh packed array before keyed definitions lose their construction context.

- [Design and validation plan](design-doc/01-lower-computed-array-elements-without-redundant-definitions.md)
- [Implementation diary](log/01-diary.md)
- [Evidence](sources/) and [tasks](tasks.md)
