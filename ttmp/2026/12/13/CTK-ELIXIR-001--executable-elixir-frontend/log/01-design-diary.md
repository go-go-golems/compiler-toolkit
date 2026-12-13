---
Title: Design diary
Ticket: CTK-ELIXIR-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Compile a sequential Elixir subset into executable toolkit IR and make pattern decisions inspectable."
LastUpdated: 2026-12-13T10:32:23.366429114-05:00
WhatFor: "Compile a sequential Elixir subset into executable toolkit IR and make pattern decisions inspectable."
WhenToUse: "Resume the design and trace decisions to the source snapshot."
---

# Design diary

## Step 1 — Establish the initial scope

Compile a sequential Elixir subset into executable toolkit IR and make pattern decisions inspectable. Start with a guarded list sum through Code.string_to_quoted! and keep a normalized fixture usable without a local parser.

### Prompt context

> Ok, create the tickets, and then create a design doc for each ticket. Start with a top-level parent ticket that contains a detailed ROADMAP.md so that we have a full context file to refer to, especially as we flesh out the tickets after a compaction.

This ticket owns item 8 in the [parent roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md). The request covers design and planning.

### Evidence and decisions

I reviewed `packages/toolkit/src/frag.ts`, `apps/js/src/ir.ts`, `apps/typed/src/compiler.ts` at `39f7e27` and wrote the [design](../design-doc/01-from-quoted-elixir-to-ordered-pattern-matching.md). Publish the term fixtures, clause semantics, expected failures and source mapping for the runtime, native compiler and UI.

### Remaining work

No implementation, compiler gate or commit yet. The [task list](../tasks.md) tracks the work. See the [parent diary](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md) for workspace setup and validation.
