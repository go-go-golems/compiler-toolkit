---
Title: Shared compiler algorithms
Ticket: CTK-STD-001
Status: active
Topics:
    - tooling
    - js
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Share sealed-block SSA construction and live-value analysis while keeping language policy at call sites."
LastUpdated: 2026-12-13T10:32:14.017921219-05:00
WhatFor: "Share sealed-block SSA construction and live-value analysis while keeping language policy at call sites."
WhenToUse: "Compare RegSsa in translate.ts with SsaBuilder in Mid and compare the three live-value consumers before moving code."
---

# Shared compiler algorithms

[Roadmap](../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md) · [Tasks](tasks.md) · [Diary](log/01-design-diary.md) · [Changelog](changelog.md)

Share sealed-block SSA construction and live-value analysis while keeping language policy at call sites.

## Starting point

Compare RegSsa in translate.ts with SsaBuilder in Mid and compare the three live-value consumers before moving code.

Read [**SSA construction and liveness over block parameters**](design-doc/01-ssa-construction-and-liveness-over-block-parameters.md). Check block argument mapping, loop repair and unreachable blocks before removing the old implementations.

## State at creation

Design prepared against `39f7e27`. Implementation and verdicts remain open. Check the task list and latest diary entry before resuming.
