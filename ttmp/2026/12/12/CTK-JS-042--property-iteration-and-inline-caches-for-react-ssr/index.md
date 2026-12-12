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
Summary: "One investigation and implementation backlog for React SSR property access."
LastUpdated: 2026-12-12T18:06:19.430837573-05:00
WhatFor: "Track the evidence and the remaining production changes."
WhenToUse: "When planning a property iteration change."
---

# Property iteration and inline caches for React SSR

This ticket contains the investigation, design and implementation backlog for property iteration. The numeric labels in [tasks](tasks.md) refer to the original plan. They are work packages within CTK-JS-042.

- [Intern guide](design-doc/01-from-property-load-misses-to-a-composable-property-iteration-ir.md)
- [Investigation diary](log/01-diary.md) and [changelog](changelog.md)
- [Native call sites](sources/loads.json) and [V8 data edges](sources/graphs.txt)
- [Six-render comparison](sources/comparison.txt) and [isolated pilot](scripts/03-private-map.sh)
- [Observable getter example](scripts/04-observable.js) and [Node output](sources/observable.txt)

The investigation found 35,216 miss calls for the property named `call`. A private-map experiment reduced those to 11. The compiler in the worktree is unchanged. The next task is a production cache change with mutation tests, followed by the region migration.
