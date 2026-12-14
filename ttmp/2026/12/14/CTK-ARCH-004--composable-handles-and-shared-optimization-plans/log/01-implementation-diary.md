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

## Step 2 — Move graph, operation and rule lookup onto ordered views

The design is in 410bcef. Migrating actual consumers made two subtleties apparent. A dependency list can have two edges to one node, and combined rule sets can contain distinct rules with the same name.

### Prompt Context

See Step 1 for the request.

This change covers definitions and consumers. The plan editor is the next use of this view.

### What I did

Added Collection, Stages and typed stage handles. Switched code generators, frontends, graph inspection and documentation with scripts/01-migrate-lookups.py. Operations read the original registry directly.

### Why

Order and membership have distinct semantics. A filtered rule collection must resolve the first remaining declaration. Rebuilding an index on each instruction would move allocation into every compiler's inner loop.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base e592c86 --suites test/packages/toolkit,typecheck/packages/toolkit,definitions/quickjs,definitions/dist` ran 19/19 items, 81 checks per mode plus declarations and QuickJS. See sources/handles2.txt.

### What didn't work

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base e592c86 --suites test/packages/toolkit,typecheck/packages/toolkit,typecheck/packages/mid,typecheck/packages/workbench,typecheck/apps/workbench,definitions/quickjs` reported `test/types.test.ts(161,9): error TS2451: Cannot redeclare block-scoped variable 'size'.` The second declaration was at line 227. Renamed it and linked the definitions suites with `npm run -s gate -- link ttmp/2026/12/13/CTK-API-001--composable-compiler-api/gate` so QuickJS actually appeared in the demands.

### What I learned

Rejecting mixed writes needs an intersection of possible value types. A single stage whose value is a union still admits that union.

### What was tricky to build

Kept repeated edges in order and rebuilt the name index after filtering. No stage computation or documentation callback runs while describing handles.

### What warrants a second pair of eyes

Check the implicit param operation and IR.complete() consumers. The former participates in inspection but never needs an explicit lowering case.

### What should be done in the future

Use the same Collection for occurrence IDs. Verify the complete workspace after the scheduler migration.

### Code review instructions

Read collection.ts, stages.ts and definitions.test.ts together, then compare the Workbench graph projection to the manual.

### Technical details

Tests cover membership, repeated rules, repeated inputs, live output labels, get/set/invalidate, and typed lookup after filtering. The registry view is live. Filtered membership is a snapshot.
