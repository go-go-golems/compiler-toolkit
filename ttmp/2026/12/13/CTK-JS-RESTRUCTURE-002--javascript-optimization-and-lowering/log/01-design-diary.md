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

## Step 2. Separate training from the profile and distinguish two control-flow views

A function has a CFG whose edges carry ordinary block arguments. A guard can also leave in the middle of a block. Copying a callee has to find both kinds of destinations, while speculative dominance must be computed over ordinary edges.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Separated the profile format, validation and algebra from the host recorder and fault injection. Replaced the inliner’s DFS with `tk.std.depthFirst(tk.view.graph(...))` and moved state lookup and argument forwarding to `tjs-flow.ts`. Retyping builds its index per iteration. Virtualization updates its own map as it rewrites uses.

### Why

An implicit edge participates in reachability without establishing that later instructions dominate the resume block.

### What worked

`npm run -s gate -- test --here --base 124a63b --suites typecheck/apps/js,js/flow` passed with [24 tests per mode](../sources/js-flow2.txt), including both Node capture tests, the proxy trap probe, and the four join paths.

### What didn't work

`npm run -s gate -- test --here --base 124a63b --suites typecheck/apps/js` failed. `test/profile.test.ts(339,11): error TS2339: Property 'ProfileRecorder' does not exist on type 'typeof import("/home/manuel/.cache/ctk-gate/gated/jobs/59ab7c-j2/enforce/apps/js/src/profile")'.` Moved that dynamic import. The installed TypeScript 7.0.2 package returned undefined for createLanguageService and createSourceFile. Used source boundaries and the gate instead.

### What I learned

The recorder still uses the same slot merge and sort operations as recorded profiles. Neither operation needs the host interpreter.

### What was tricky to build

A state can be replaced while transforming a function. A persistent index keyed by block would go stale.

### What warrants a second pair of eyes

See the bail branch of map-effects.test.ts. It verifies exclusion from ordinary reachability, inclusion in extended order, and argument index one.

### What should be done in the future

Extract planning, resumption, lowering and linking with the same distinction.

### Code review instructions

Compare inline.ts with tjs-flow.ts and inspect the package exports and pipeline separately.

### Technical details

The minimum independent of Node capture is eight effects and fourteen profile cases. The measured run has sixteen profile cases.
