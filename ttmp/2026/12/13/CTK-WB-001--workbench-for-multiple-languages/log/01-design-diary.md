---
Title: Design diary
Ticket: CTK-WB-001
Status: active
Topics:
    - tooling
    - js
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Make the shared workbench useful for C and JS and restore selected interactive features from IR Workbench."
LastUpdated: 2026-12-13T10:32:20.266273342-05:00
WhatFor: "Make the shared workbench useful for C and JS and restore selected interactive features from IR Workbench."
WhenToUse: "Resume the design and trace decisions to the source snapshot."
---

# Design diary

## Step 1 — Establish the initial scope

Make the shared workbench useful for C and JS and restore selected interactive features from IR Workbench. Start today with source, bytecode, Ign and host execution. Use CTK-API-001 for the subsequent controls and help milestone.

### Prompt context

> Ok, create the tickets, and then create a design doc for each ticket. Start with a top-level parent ticket that contains a detailed ROADMAP.md so that we have a full context file to refer to, especially as we flesh out the tickets after a compaction.

This ticket owns item 6 in the [parent roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md). The request covers design and planning.

### Evidence and decisions

I reviewed `packages/workbench/src/page/views.ts`, `packages/workbench/src/adapter.ts`, `apps/workbench/src/ctk.ts` at `39f7e27` and wrote the [design](../design-doc/01-adding-javascript-to-the-existing-workbench.md). Exercise both projects through real worker messages, edits, cancellation, reload and execution from the offline page.

### Remaining work

No implementation, compiler gate or commit yet. The [task list](../tasks.md) tracks the work. See the [parent diary](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md) for workspace setup and validation.
