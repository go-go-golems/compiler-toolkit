---
Title: Design diary
Ticket: CTK-JS-RESTRUCTURE-002
Status: active
Topics:
    - js
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Replace whole.ts with explicit JS planning, specialization, lowering and linking phases."
LastUpdated: 2026-12-13T10:32:13.741129363-05:00
WhatFor: "Replace whole.ts with explicit JS planning, specialization, lowering and linking phases."
WhenToUse: "Resume the design and trace decisions to the source snapshot."
---

# Design diary

## Step 1 — Establish the initial scope

Replace whole.ts with explicit JS planning, specialization, lowering and linking phases. Trace a profiled named load from Ign to its miss path and compare it with an effect-free compiled function.

### Prompt context

> Ok, create the tickets, and then create a design doc for each ticket. Start with a top-level parent ticket that contains a detailed ROADMAP.md so that we have a full context file to refer to, especially as we flesh out the tickets after a compaction.

This ticket owns item 3 in the [parent roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md). The request covers design and planning.

### Evidence and decisions

I reviewed `apps/js/src/whole.ts`, `apps/js/src/lower.ts`, `apps/js/src/maps.ts` at `39f7e27` and wrote the [design](../design-doc/01-splitting-whole-compilation-around-tjs-contracts.md). Require evidence that failed guards preserve prior effects and that late rewrites preserve heap facts.

### Remaining work

No implementation, compiler gate or commit yet. The [task list](../tasks.md) tracks the work. See the [parent diary](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md) for workspace setup and validation.
