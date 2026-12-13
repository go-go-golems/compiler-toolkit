---
Title: Where React SSR spends time and which compiler change to try next
Ticket: CTK-JS-044
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T19:55:42.4909892-05:00
WhatFor: ""
WhenToUse: ""
---

# Where React SSR spends time and which compiler change to try next

## Measurement boundary

The reference is [JS-043 run r4779](../../CTK-JS-043--react-ssr-baseline-after-property-iteration/sources/js043-remeasure-1.md). The profile uses 200 renders of 200 rows with seed 12345. Training used two renders of 50 rows with seed 54321. All comparisons use Node 22.23.5. Elapsed times come from the scheduled run on uu. The investigation here uses local counters to locate work.
