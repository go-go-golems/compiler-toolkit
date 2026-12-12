---
Title: Property iteration and inline caches for React SSR
Ticket: CTK-JS-042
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
LastUpdated: 2026-12-12T18:06:19.430837573-05:00
WhatFor: ""
WhenToUse: ""
---

# Property iteration and inline caches for React SSR

This ticket contains the investigation, design and implementation backlog for property iteration. The numeric labels in [tasks](tasks.md) refer to the original plan. They are work packages within CTK-JS-042.

- [Intern guide](design-doc/01-from-property-load-misses-to-a-composable-property-iteration-ir.md)
- [Investigation diary](log/01-diary.md) and [changelog](changelog.md)
- [Native call sites](sources/loads.json) and [V8 data edges](sources/graphs.txt)
