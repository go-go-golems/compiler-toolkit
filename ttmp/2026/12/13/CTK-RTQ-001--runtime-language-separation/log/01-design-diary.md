---
Title: Design diary
Ticket: CTK-RTQ-001
Status: active
Topics:
    - js
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Separate RTQ checking from JS runtime bindings and decide whether a second heap justifies a shared language package."
LastUpdated: 2026-12-13T10:32:24.952326497-05:00
WhatFor: "Separate RTQ checking from JS runtime bindings and decide whether a second heap justifies a shared language package."
WhenToUse: "Resume the design and trace decisions to the source snapshot."
---

# Design diary

## Step 1 — Establish the initial scope

Separate RTQ checking from JS runtime bindings and decide whether a second heap justifies a shared language package. Use the import census and the cons and tuple fixtures from 08. Coordinate the term ABI with 10 and the builder with 07.

### Prompt context

> Ok, create the tickets, and then create a design doc for each ticket. Start with a top-level parent ticket that contains a detailed ROADMAP.md so that we have a full context file to refer to, especially as we flesh out the tickets after a compaction.

This ticket owns item 9 in the [parent roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md). The request covers design and planning.

### Evidence and decisions

I reviewed `apps/js/src/rtq/check.ts`, `apps/js/src/rtq/lib.ts`, `apps/js/src/rtq/classes.ts` at `39f7e27` and wrote the [design](../design-doc/01-testing-rtq-with-two-object-models.md). A negative extraction decision is complete when it identifies the required JS assumptions and leaves one supported runtime path per language.

### Remaining work

No implementation, compiler gate or commit yet. The [task list](../tasks.md) tracks the work. See the [parent diary](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md) for workspace setup and validation.
