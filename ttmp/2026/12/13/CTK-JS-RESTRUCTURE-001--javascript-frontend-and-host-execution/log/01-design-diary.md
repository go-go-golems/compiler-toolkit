---
Title: Design diary
Ticket: CTK-JS-RESTRUCTURE-001
Status: active
Topics:
    - js
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Split source generation, listing recovery and host execution while maintaining one bytecode program contract."
LastUpdated: 2026-12-13T10:32:10.437583272-05:00
WhatFor: "Split source generation, listing recovery and host execution while maintaining one bytecode program contract."
WhenToUse: "Resume the design and trace decisions to the source snapshot."
---

# Design diary

## Step 1 — Establish the initial scope

Split source generation, listing recovery and host execution while maintaining one bytecode program contract. Begin at compileTree, FunctionGenerator and translateFunction. Agree on function identity and refusal reporting with item 03.

### Prompt context

> Ok, create the tickets, and then create a design doc for each ticket. Start with a top-level parent ticket that contains a detailed ROADMAP.md so that we have a full context file to refer to, especially as we flesh out the tickets after a compaction.

This ticket owns item 2 in the [parent roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md). The request covers design and planning.

### Evidence and decisions

I reviewed `apps/js/src/front/generate.ts`, `apps/js/src/program.ts`, `apps/js/src/translate.ts` at `39f7e27` and wrote the [design](../design-doc/01-from-source-and-listings-to-executable-ign.md). Review abrupt completion, lexical bindings and the browser import graph together with the module and host tests.

### Remaining work

No implementation, compiler gate or commit yet. The [task list](../tasks.md) tracks the work. See the [parent diary](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md) for workspace setup and validation.
