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

## Step 3 — Give steps their own identity and editor

The view implementation landed in 9aa4155 and 613788b. The second commit migrated the consumers and integrated the view with the manual. The two commits form one change.

### Prompt Context

See Step 1 for the request.

Pipelines now carry occurrence IDs into both direct execution and replay. Typed and JS no longer construct separate identity arrays.

### What I did

Added Plan, Step and BoundStep. Kept sequential execution in Pipeline. Migrated Typed, JS, backend inspection, Mid's replay boundaries, examples and Workbench. See scripts/02-migrate-schedules.py and its Pipeline source template.

### Why

Prefix reuse compares ID and pass identity. Replacing the second fold must leave the first available as evidence. A reused nested pipeline could hide an edit in its body, so replay stops before the nested occurrence.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base e592c86 --suites test/packages/toolkit,typecheck/packages/toolkit,typecheck/packages/mid,typecheck/apps/typed,test/apps/typed,typecheck/apps/workbench,typecheck/packages/backend,typecheck/apps/js,definitions/dist,definitions/quickjs,definitions/session` passed 32 items (sources/plans.txt). After adding nested-plan, context and guard tests, the Step 2 toolkit command passed 19 items again, 85 checks per mode (sources/plans2.txt). Typed verified four reused and three executed steps after disabling 4:fold.

### What didn't work

The Step 2 commit command used `git commit ... -- $(git diff --name-only -- apps packages) ...` after staging. At that point the diff of unstaged edits was empty, so only new files and ticket material were included. `git commit -m 'refactor(toolkit)!: migrate compiler clients to ordered views and typed stage access' -- apps packages` completed the change. Neither plan test request failed.

### What I learned

An ID pairs a position in the author's original definition with an implementation independent of its current position. Explicit IDs also allow comparisons across separately authored definitions.

### What was tricky to build

Snapshotting only the order misses mutations of the selected handles. Bind all pass references, switches and guards before evaluating the first guard. The test that disables the next pass inside a guard demonstrates the difference.

### What warrants a second pair of eyes

Look at the difference between a sealed preset and a shared leaf pass. Lambdas, settings and leaf implementations have stable semantics for the lifetime of a replay owner.

### What should be done in the future

Compare the same editing operations with Mid's legal placement rules and verify that the replay boundary still splits at function processing.

### Code review instructions

Start at plan.ts. Follow Pipeline.active into Replay.run, then the two Typed folds in apps/typed/test/replay.test.ts. Compare the stored evidence with the Workbench projection.

### Technical details

Pipeline.use accepts passes and build-time callbacks. Plan.bind resolves runtime guards. A context can narrow the active set. Adjacent insertions leave the anchor ID intact. A captured result records only active entries.

## Step 4 — Replace the Mid editor and migrate its clients

The shared plan landed in 37934e4. Mid now owns execution and legality through the same ordered editor used by ordinary pipelines.

### Prompt Context

See Step 1 for the request.

The mid object provides standard and baseline presets, selection and replay. The compiler option and Elixir stage are called midPlan. The existing benchmark data column named optimizeMid remains a measurement label.

### What I did

Removed MidStep, MidSteps and the independent strategy editor. Moved inline placement, validation and post-change continuation handling into MidPlan. Migrated JS, Workbench, Wasm, C, Elixir and benchmarks. See scripts/03-mid-plan.py and 04-migrate-mid-callers.py.

### Why

A common editor is useful only if the scheduler can still prohibit illegal changes. In particular a function pass cannot replace the module inliner. A continuation needs its head's actual change decision.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base e592c86 --suites test/packages/mid,typecheck/packages/mid,typecheck/packages/backend,typecheck/apps/js,typecheck/apps/workbench,typecheck/apps/wasm,typecheck/apps/elixir,typecheck/apps/c,typecheck/tools/bench-js` passed 30/30, including 100 Mid tests in both modes and type checks of its clients. The next run added cross-scheduler fragment and changed-guard cases.

### What didn't work

`ls ttmp/2026/12/13/CTK-LAB-002*/gate` produced `zsh:1: no matches found: ttmp/2026/12/13/CTK-LAB-002*/gate`. The Workbench ticket is dated December 14. The browser script writes two PNG files into that historical ticket. I copied its new captures into this ticket and put the two tracked originals back.

### What I learned

Execution evidence retains event.slot as an observation. Live declarations expose step.id. The Workbench uses this ID to associate a toggle with a specific execution and its help.

### What was tricky to build

Binding a guard to the frontend's facts can invalidate a replayed prefix even when the underlying pass has not changed. Compare bound decisions. Escape information remains tied to the particular working copy.

### What warrants a second pair of eyes

Review the inline fallback and the distinction between a disabled head and a head that ran without changing anything. Also review JS cache identity when passed the preset object or its name.

### What should be done in the future

Finish integrated verification on both native architectures after unlinking local definitions, browser and experiment suites.

### Code review instructions

Compare packages/mid/src/opt/pipeline.ts with packages/mid/test/opt.test.ts, then examine the C and Wasm callers to see which passes remain mandatory.

### Technical details

The experiment applies one fragment to either occurrence of fold, both, or neither. The saved results in sources/experiment.txt show an interaction in image size. The controlled comparison does not measure time.
