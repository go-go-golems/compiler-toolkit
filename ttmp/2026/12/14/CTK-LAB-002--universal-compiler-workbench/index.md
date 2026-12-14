---
Title: Universal compiler workbench
Ticket: CTK-LAB-002
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/14/CTK-ARCH-003--composable-compiler-architecture/design-doc/01-building-and-evaluating-a-composable-compiler-toolkit.md
      Note: Parent program and integration ownership
    - Path: repo://ttmp/2026/12/14/CTK-LAB-002--universal-compiler-workbench/design-doc/01-inspecting-and-comparing-compiler-strategies-in-the-workbench.md
      Note: Design and implementation guide
ExternalSources: []
Summary: Expose dependencies, pass occurrences, evidence and target comparisons through the existing Workbench protocol.
LastUpdated: 2026-12-14T11:11:58.905492964-05:00
WhatFor: Track work and decisions for CTK-LAB-002.
WhenToUse: When starting the work, integrating a change or reviewing results.
---

# Universal compiler workbench

[Inspecting and comparing compiler strategies in the Workbench](design-doc/01-inspecting-and-comparing-compiler-strategies-in-the-workbench.md)

Expose dependencies, pass occurrences, evidence and target comparisons through the existing Workbench protocol.

## Handoff

The implementation adds passive graph inspection for Typed and JavaScript and a standalone page for five language projects. See the [user guide](../../../../../apps/workbench/README.md) for build commands and the end of this ticket's guide for the support matrix.

Parent program [CTK-ARCH-003](../CTK-ARCH-003--composable-compiler-architecture/index.md).

[Chromium procedure](scripts/01-graph-browser.ts) · [Recorded interactions](sources/interaction.txt) · [Wide layout](sources/graph-wide.png) · [Narrow layout](sources/graph-narrow.png) · [Browser diary](log/02-browser-smoke-implementation-diary.md)

[Implementation tasks](tasks.md) · [Diary](log/01-design-and-implementation-diary.md) · [Changelog](changelog.md)
