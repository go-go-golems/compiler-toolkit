---
Title: Runtime language separation
Ticket: CTK-RTQ-001
Status: active
Topics:
    - js
    - backend
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Separate RTQ checking from JS runtime bindings and decide whether a second heap justifies a shared language package."
LastUpdated: 2026-12-13T10:32:23.478423276-05:00
WhatFor: "Separate RTQ checking from JS runtime bindings and decide whether a second heap justifies a shared language package."
WhenToUse: "Use the import census and the cons and tuple fixtures from 08. Coordinate the term ABI with 10 and the builder with 07."
---

# Runtime language separation

[Roadmap](../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md) · [Tasks](tasks.md) · [Diary](log/01-design-diary.md) · [Changelog](changelog.md)

Separate RTQ checking from JS runtime bindings and decide whether a second heap justifies a shared language package.

## Starting point

Use the import census and the cons and tuple fixtures from 08. Coordinate the term ABI with 10 and the builder with 07.

Read [**Testing RTQ with two object models**](design-doc/01-testing-rtq-with-two-object-models.md). A negative extraction decision is complete when it identifies the required JS assumptions and leaves one supported runtime path per language.

## State at creation

Design prepared against `39f7e27`. Implementation and verdicts remain open. Check the task list and latest diary entry before resuming.
