---
Title: Composable Mid optimization and backend preparation
Ticket: CTK-MID-002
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
    - Path: repo://ttmp/2026/12/14/CTK-MID-002--composable-mid-optimization-and-backend-preparation/design-doc/01-making-mid-optimization-editable-without-changing-its-assumptions.md
      Note: Design and implementation guide
ExternalSources: []
Summary: Expose editable Mid strategies while preserving conditional execution, semantic permissions and mandatory backend preparation.
LastUpdated: 2026-12-14T11:11:54.864373602-05:00
WhatFor: Track work and decisions for CTK-MID-002.
WhenToUse: When starting the work, integrating a change or reviewing results.
---

# Composable Mid optimization and backend preparation

[Making Mid optimization editable without changing its assumptions](design-doc/01-making-mid-optimization-editable-without-changing-its-assumptions.md)

Expose editable Mid strategies while preserving conditional execution, semantic permissions and mandatory backend preparation.

## Handoff

Uses CORE legality findings and coordinates root placement with RUNTIME. The guide starts from the design at `6e5cf36`. Section 7 covers the shipped API and section 8 records the evidence. The coordinator owns the final check across all six tickets.

Parent program [CTK-ARCH-003](../CTK-ARCH-003--composable-compiler-architecture/index.md).



[Implementation tasks](tasks.md) · [Design diary](log/01-design-and-implementation-diary.md) · [Implementation diary](log/02-mid-implementation-diary.md) · [Changelog](changelog.md)
