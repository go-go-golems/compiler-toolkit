---
Title: Workbench for multiple languages
Ticket: CTK-WB-001
Status: active
Topics:
    - tooling
    - js
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Make the shared workbench useful for C and JS and restore selected interactive features from IR Workbench."
LastUpdated: 2026-12-13T10:32:18.86575347-05:00
WhatFor: "Make the shared workbench useful for C and JS and restore selected interactive features from IR Workbench."
WhenToUse: "Start today with source, bytecode, Ign and host execution. Use CTK-API-001 for the subsequent controls and help milestone."
---

# Workbench for multiple languages

[Roadmap](../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md) · [Tasks](tasks.md) · [Design diary](log/01-design-diary.md) · [Implementation diary](log/02-workbench-implementation-diary.md) · [Changelog](changelog.md)

Make the shared workbench useful for C and JS and restore selected interactive features from IR Workbench.

## Starting point

Start today with source, bytecode, Ign and host execution. Use CTK-API-001 for the subsequent controls and help milestone.

Read [**Adding JavaScript to the existing workbench**](design-doc/01-adding-javascript-to-the-existing-workbench.md). Exercise both projects through real worker messages, edits, cancellation, reload and execution from the offline page.

## Current implementation

Build with `npm run build -w apps/workbench -- --js` and open `apps/workbench/dist/workbench-js.html`. The standalone C build still uses the previous project store. See the [implementation diary](log/02-workbench-implementation-diary.md) for test evidence, choices and the remaining dependency on CTK-API-001.
