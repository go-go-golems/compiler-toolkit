---
Title: Design diary
Ticket: CTK-MID-001
Status: active
Topics:
    - backend
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Give compilers one Mid program artifact and move common execution services out of the Wasm frontend."
LastUpdated: 2026-12-13T10:32:21.87305418-05:00
WhatFor: "Give compilers one Mid program artifact and move common execution services out of the Wasm frontend."
WhenToUse: "Resume the design and trace decisions to the source snapshot."
---

# Design diary

## Step 1 — Establish the initial scope

Give compilers one Mid program artifact and move common execution services out of the Wasm frontend. Follow one imported function and one exported function from RuntimeModule.finish through removeDeadFunctions and compileNative.

### Prompt context

> Ok, create the tickets, and then create a design doc for each ticket. Start with a top-level parent ticket that contains a detailed ROADMAP.md so that we have a full context file to refer to, especially as we flesh out the tickets after a compaction.

This ticket owns item 7 in the [parent roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md). The request covers design and planning.

### Evidence and decisions

I reviewed `apps/wasm/src/runtime.ts`, `apps/wasm/src/run/native.ts`, `apps/js/src/rtq/lib.ts` at `39f7e27` and wrote the [design](../design-doc/01-building-and-running-mid-programs-across-frontends.md). Check index consistency after renumbering, host isolation and browser-safe imports across C, Wasm, JS, QuickJS and tooling.

### Remaining work

No implementation, compiler gate or commit yet. The [task list](../tasks.md) tracks the work. See the [parent diary](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md) for workspace setup and validation.
