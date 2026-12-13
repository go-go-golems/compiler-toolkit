---
Title: Design diary
Ticket: CTK-API-001
Status: active
Topics:
    - tooling
    - js
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Make definitions inspectable, keep compilation state local and let one parameter declaration drive a compiler and its UI."
LastUpdated: 2026-12-13T10:32:18.721878887-05:00
WhatFor: "Make definitions inspectable, keep compilation state local and let one parameter declaration drive a compiler and its UI."
WhenToUse: "Resume the design and trace decisions to the source snapshot."
---

# Design diary

## Step 1 — Establish the initial scope

Make definitions inspectable, keep compilation state local and let one parameter declaration drive a compiler and its UI. Use the current Typed pipeline and the JS inliner as independent examples. Check item 01 before finalizing method names.

### Prompt context

> Ok, create the tickets, and then create a design doc for each ticket. Start with a top-level parent ticket that contains a detailed ROADMAP.md so that we have a full context file to refer to, especially as we flesh out the tickets after a compaction.

This ticket owns item 5 in the [parent roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md). The request covers design and planning.

### Evidence and decisions

I reviewed `packages/toolkit/src/stages.ts`, `packages/toolkit/src/pass.ts`, `packages/toolkit/src/ir.ts` at `39f7e27` and wrote the [design](../design-doc/01-definitions-sessions-parameters-and-documentation.md). Review stage invalidation, mutable artifact ownership, public type inference and behavior when no UI is present.

### Remaining work

No implementation, compiler gate or commit yet. The [task list](../tasks.md) tracks the work. See the [parent diary](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md) for workspace setup and validation.
