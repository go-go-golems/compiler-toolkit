---
Title: Compile the CTK JS frontend natively
Ticket: CTK-JS-APPS-004
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Native CTK JS frontend.
LastUpdated: 2026-12-12T23:26:04.847650476-05:00
WhatFor: Application coverage on the native JS runtime.
WhenToUse: Replaying the native workloads.
---

# Native CTK JS frontend

## Workload and acceptance

Compile the actual bundled source frontend to native code. Have it compile the Mustache bundle and verify bytecode with the host compiler. Try the frontend bundle itself as an input once the smaller application works.

## Initial approach

Use the emitted frontend from APPS-002. Six native class factories currently fail. Extend class handling for getters, inheritance and super as required by the compiler. Test fresh identities, constructor returns and receiver binding. Account for typed views, weak keys and builtins as observed. Replacing the class definitions by hand would no longer test the original code.

The previous observations are in CTK-JS-APPS-002, `sources/blockers.json`. Reuse the pinned inputs and compilation APIs. Record native results separately from any host diagnostics.
