---
Title: From property load misses to a composable property iteration IR
Ticket: CTK-JS-042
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
LastUpdated: 2026-12-12T18:06:22.966462015-05:00
WhatFor: ""
WhenToUse: ""
---

# From property load misses to a composable property iteration IR

An inherited method load is the first problem to solve in the property loop. The native and TurboFan records in this ticket identify the two primary sites.
