---
Title: Design diary
Ticket: CTK-STD-001
Status: active
Topics:
    - tooling
    - js
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Share sealed-block SSA construction and live-value analysis while keeping language policy at call sites."
LastUpdated: 2026-12-13T10:32:16.482944034-05:00
WhatFor: "Share sealed-block SSA construction and live-value analysis while keeping language policy at call sites."
WhenToUse: "Resume the design and trace decisions to the source snapshot."
---

# Design diary

## Step 1 — Establish the initial scope

Share sealed-block SSA construction and live-value analysis while keeping language policy at call sites. Compare RegSsa in translate.ts with SsaBuilder in Mid and compare the three live-value consumers before moving code.

### Prompt context

> Ok, create the tickets, and then create a design doc for each ticket. Start with a top-level parent ticket that contains a detailed ROADMAP.md so that we have a full context file to refer to, especially as we flesh out the tickets after a compaction.

This ticket owns item 4 in the [parent roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md). The request covers design and planning.

### Evidence and decisions

I reviewed `packages/mid/src/ssa.ts`, `apps/js/src/translate.ts`, `packages/mid/src/opt/gcroots.ts` at `39f7e27` and wrote the [design](../design-doc/01-ssa-construction-and-liveness-over-block-parameters.md). Check block argument mapping, loop repair and unreachable blocks before removing the old implementations.

### Remaining work

No implementation, compiler gate or commit yet. The [task list](../tasks.md) tracks the work. See the [parent diary](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md) for workspace setup and validation.
