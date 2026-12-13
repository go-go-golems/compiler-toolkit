---
Title: Design diary
Ticket: CTK-ELIXIR-002
Status: active
Topics:
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Compile the executable Elixir subset to native code through Mid with exact terms, bounded tail-call stack use and precise roots."
LastUpdated: 2026-12-13T10:32:26.558146698-05:00
WhatFor: "Compile the executable Elixir subset to native code through Mid with exact terms, bounded tail-call stack use and precise roots."
WhenToUse: "Resume the design and trace decisions to the source snapshot."
---

# Design diary

## Step 1 — Establish the initial scope

Compile the executable Elixir subset to native code through Mid with exact terms, bounded tail-call stack use and precise roots. Take the reference cases from 08, Mid artifact from 07 and the runtime decision from 09. Start with a direct call and the guarded list sum.

### Prompt context

> Ok, create the tickets, and then create a design doc for each ticket. Start with a top-level parent ticket that contains a detailed ROADMAP.md so that we have a full context file to refer to, especially as we flesh out the tickets after a compaction.

This ticket owns item 10 in the [parent roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md). The request covers design and planning.

### Evidence and decisions

I reviewed `packages/mid/src/opt/gcroots.ts`, `packages/mid/src/opt/tre.ts`, `apps/js/src/rtq/gc.ts` at `39f7e27` and wrote the [design](../design-doc/01-terms-calls-and-collection-in-compiled-elixir.md). Demonstrate equivalent values, failures and tail behavior before reporting allocation, code size and throughput changes.

### Remaining work

No implementation, compiler gate or commit yet. The [task list](../tasks.md) tracks the work. See the [parent diary](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md) for workspace setup and validation.
