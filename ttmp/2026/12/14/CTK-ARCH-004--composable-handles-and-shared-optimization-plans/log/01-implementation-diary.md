---
Title: Implementation diary
Ticket: CTK-ARCH-004
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Engineering record for the shared handle and plan refactor."
LastUpdated: 2026-12-14T13:44:10.15497818-05:00
WhatFor: "Review and reproduce the compiler API migration."
WhenToUse: "When editing a compiler graph, pipeline or backend preparation schedule."
---

# Implementation diary

## Step 1 — Trace the current API and decide what to share

I followed a graph lookup, a repeated fold and a Mid conditional cleanup through the implementation. I created the follow-up ticket and designed one public editing grammar around those clients.

### Prompt Context

> do we still have verbs like stageNamed and midStrategy and such? those seem to be a bit incosistent granularity / composability wise? can you show me but with typescript tyeps?

> Ok, create a new ticket, + design doc, then implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

The request covers the API proposed in the preceding exchange. I am treating it as a breaking refactor on the integration branch, with Typed and Mid as independent consumers.

### What I did

Used `docmgr ticket create-ticket` and `docmgr doc add` for the design and diary. Inspected the toolkit, Mid, Typed and worker boundaries at `e592c86`.

### Why

A new name for a lookup would leave pass identity and replay filtering duplicated.

### What worked

The earlier Typed study provides a discriminating fixture. Disabling the first fold changes how often the second one is useful.

### What didn't work

A shell search with `apps/workbench/src/cli*` returned `zsh:1: no matches found: apps/workbench/src/cli*`. I searched existing directories with ripgrep instead.

### What I learned

The implicit parameter operation is internally looked up during ordinary construction. Operation lookup must not allocate a complete view on every call.

### What was tricky to build

The stage path must preserve literal types through selection. Mid's dependent cleanups must still refer to the same head after editing.

### What warrants a second pair of eyes

Check protected presets, nested replay and the region-specific insertion rule.

### What should be done in the future

Implement traversal first, then the shared editor and compiler migrations.

### Code review instructions

Start with the [design](../design-doc/01-typed-collections-and-editable-plans-across-compiler-irs.md) and compare `packages/toolkit/src/pass.ts` with `packages/mid/src/opt/pipeline.ts`.

### Technical details

The base is `e592c86` on `ctk-arch/integration`. The worktree had no tracked edits. Unrelated untracked files stay untouched.
