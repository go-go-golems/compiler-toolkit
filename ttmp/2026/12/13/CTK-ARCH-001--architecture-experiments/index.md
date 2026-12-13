---
Title: Architecture experiments
Ticket: CTK-ARCH-001
Status: complete
Topics:
    - tooling
    - js
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Test proposed abstractions on existing compilers before expanding the public toolkit.
LastUpdated: 2026-12-13T11:07:54.019055007-05:00
WhatFor: Test proposed abstractions on existing compilers before expanding the public toolkit.
WhenToUse: Reproduce the import census and pin a small JS fixture plus the existing Acorn and React SSR workloads.
---

# Architecture experiments

[Roadmap](../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md) · [Tasks](tasks.md) · [Diary](log/01-design-diary.md) · [Changelog](changelog.md)

Test proposed abstractions on existing compilers before expanding the public toolkit.

## Starting point

Reproduce the import census and pin a small JS fixture plus the existing Acorn and React SSR workloads.

Read [**Deciding which compiler APIs to share**](design-doc/01-deciding-which-compiler-apis-to-share.md). Publish independent decisions as evidence becomes available so one inconclusive experiment cannot block the rest.

## Findings

[Measured decisions](design-doc/02-measured-decisions-for-lowering-sessions-browser-inspection-and-terms.md) give the lowering, graph, docs and term recommendations, with commands and the limits of the evidence. See the [timing failure](sources/ctkarch1-failure.txt) before increasing session retention.
