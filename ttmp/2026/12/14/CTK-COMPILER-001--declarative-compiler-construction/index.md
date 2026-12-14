---
Title: Declarative compiler construction
Ticket: CTK-COMPILER-001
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
    - Path: repo://ttmp/2026/12/14/CTK-COMPILER-001--declarative-compiler-construction/design-doc/01-declaring-compiler-routes-from-source-to-independent-outputs.md
      Note: Design and implementation guide
    - Path: repo://ttmp/2026/12/14/CTK-COMPILER-001--declarative-compiler-construction/log/02-compiler-declaration-implementation-diary.md
      Note: Implementation history and qualification
    - Path: repo://ttmp/2026/12/14/CTK-COMPILER-001--declarative-compiler-construction/reference/01-building-and-editing-compilers-with-live-stages.md
      Note: Measured compiler tutorial
    - Path: repo://ttmp/2026/12/14/CTK-COMPILER-001--declarative-compiler-construction/scripts/01-demand.mjs
      Note: Reproduction script
ExternalSources: []
Summary: Declare typed outputs, edit inputs and named routes for four different compilers on one stage graph.
LastUpdated: 2026-12-14T11:11:53.588385461-05:00
WhatFor: Track work and decisions for CTK-COMPILER-001.
WhenToUse: When starting the work, integrating a change or reviewing results.
---

# Declarative compiler construction

[Declaring compiler routes from source to independent outputs](design-doc/01-declaring-compiler-routes-from-source-to-independent-outputs.md)

Declare typed outputs, edit inputs and named routes for four different compilers on one stage graph.

## Handoff

The implementation on `ctk-arch/compiler` supplies live stage handles for LANG and LAB. Typed, Halide, Query and miniKanren declare independent outputs. The [tutorial](reference/01-building-and-editing-compilers-with-live-stages.md) walks through assembly extension, runtime inputs and edits. [Recorded producer calls](log/01-demand.txt) accompany the [reproduction script](scripts/01-demand.mjs). The narrowed Gate test and checkpoint passed as r6321 and r6350. The coordinator owns the combined verdict.

Parent program [CTK-ARCH-003](../CTK-ARCH-003--composable-compiler-architecture/index.md).



[Implementation tasks](tasks.md) · [Design diary](log/01-design-and-implementation-diary.md) · [Implementation diary](log/02-compiler-declaration-implementation-diary.md) · [Changelog](changelog.md)
