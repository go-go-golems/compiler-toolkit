---
Title: Profile and optimize the guarded React SSR renderer
Ticket: CTK-JS-041
Status: complete
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: The guarded React SSR build took 11.47% less time for 200 renders. Reusing the terminal prototype check and collecting receiver keys directly reduced dictionary sorting from 613,200 calls to one.
LastUpdated: 2026-12-12T17:00:35.477716456-05:00
WhatFor: ""
WhenToUse: ""
---

# Profile and optimize the guarded React SSR renderer

The guarded React SSR build took 11.47% less time for 200 renders. Reusing the terminal prototype check and collecting receiver keys directly reduced dictionary sorting from 613,200 calls to one. The new build took 979.1 ms against 311.1 ms for Node. All checksums matched.

- [Analysis and results](design-doc/01-hotspots-after-guarded-string-dispatch.md)
- [Diary](log/01-diary.md)
- [Tasks](tasks.md) and [changelog](changelog.md)
