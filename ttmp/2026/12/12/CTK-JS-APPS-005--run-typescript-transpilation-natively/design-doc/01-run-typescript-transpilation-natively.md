---
Title: Run TypeScript transpilation natively
Ticket: CTK-JS-APPS-005
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Native TypeScript transpilation.
LastUpdated: 2026-12-12T23:26:06.75214469-05:00
WhatFor: Application coverage on the native JS runtime.
WhenToUse: Replaying the native workloads.
---

# Native TypeScript transpilation

## Workload and acceptance

Run the pinned 5.9.3 JavaScript compiler on the APPS-001 typed catalogue. Compare all emitted bytes and diagnostic codes with the existing Node oracle. Exclude file IO and project checking.

## Initial approach

Measure which of 21,748 functions execute. The host entered mapIterator once and visited 48 class definitions. Check native reachability and memory usage before lowering the whole compiler. Use existing runtime iteration and closure support. If compiling only exercised functions, keep the missing-code trap and disclose the restriction. A precomputed result or external compiler would bypass the workload.

The previous observations are in CTK-JS-APPS-002, `sources/blockers.json`. Reuse the pinned inputs and compilation APIs. Record native results separately from any host diagnostics.
