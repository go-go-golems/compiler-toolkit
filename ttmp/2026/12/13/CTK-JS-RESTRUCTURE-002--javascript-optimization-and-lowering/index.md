---
Title: JavaScript optimization and lowering
Ticket: CTK-JS-RESTRUCTURE-002
Status: active
Topics:
    - js
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Replace whole.ts with explicit JS planning, specialization, lowering and linking phases."
LastUpdated: 2026-12-13T10:32:10.729255301-05:00
WhatFor: "Replace whole.ts with explicit JS planning, specialization, lowering and linking phases."
WhenToUse: "Trace a profiled named load from Ign to its miss path and compare it with an effect-free compiled function."
---

# JavaScript optimization and lowering

[Roadmap](../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md) · [Tasks](tasks.md) · [Diary](log/01-design-diary.md) · [Changelog](changelog.md)

Replace whole.ts with explicit JS planning, specialization, lowering and linking phases.

## Starting point

Trace a profiled named load from Ign to its miss path and compare it with an effect-free compiled function.

Read [**Splitting whole compilation around TJS contracts**](design-doc/01-splitting-whole-compilation-around-tjs-contracts.md). Require evidence that failed guards preserve prior effects and that late rewrites preserve heap facts.

## State at creation

Design prepared against `39f7e27`. Implementation and verdicts remain open. Check the task list and latest diary entry before resuming.
