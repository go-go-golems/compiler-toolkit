---
Title: Property iteration and inline caches for React SSR
Ticket: CTK-JS-042
Status: complete
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Investigation and implementation results for React SSR property access.
LastUpdated: 2026-12-12T19:01:23.807055745-05:00
WhatFor: Track the evidence and the remaining production changes.
WhenToUse: When planning a property iteration change.
---

# Property iteration and inline caches for React SSR

This ticket contains the investigation, design and implementation of property iteration. The numeric labels in [tasks](tasks.md) refer to the original plan. They are work packages within CTK-JS-042.

- [Intern guide](design-doc/01-from-property-load-misses-to-a-composable-property-iteration-ir.md)
- [Investigation diary](log/01-diary.md) and [changelog](changelog.md)
- [Native call sites](sources/loads.json) and [V8 data edges](sources/graphs.txt)
- [Six-render comparison](sources/comparison.txt) and [isolated pilot](scripts/03-private-map.sh)
- [Observable getter example](scripts/04-observable.js) and [Node output](sources/observable.txt)

The production cache fix and all five iteration transformations are implemented. The guarded six-render build used 274,540,922 instructions, 14.99% fewer than the original build. All native captures matched Node. See the [implementation report](design-doc/02-implementation-and-measurements-of-the-property-iteration-passes.md) for the API migration, comparisons, validation and limits.
