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

## Step 5 — Check the public examples, browser and independent plan edits

The Mid and frontend migration landed in ac871fa. The new Gate suite executes both API guides and compares all combinations of the two Typed folds using the editable definitions.

### Prompt Context

See Step 1 for the request.

The detailed measurements and migration table are in sections 6 and 7 of the design. The integrated checkpoint has been submitted separately.

### What I did

Linked `npm run -s gate -- link ttmp/2026/12/14/CTK-ARCH-004--composable-handles-and-shared-optimization-plans/gate` and `npm run -s gate -- link ttmp/2026/12/14/CTK-LAB-002--universal-compiler-workbench/gate`. Checked the browser, both guides and a representative compiler family. Copied the graph captures and saved sources/browser.txt.

### Why

Disabling an occurrence might save work in isolation while removing a useful simplification that another occurrence depends on. Compare the variants with a fresh O1 baseline for each project. Keep replay counts separate from image size and evaluator agreement.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base e592c86 --suites test/packages/mid,typecheck/packages/mid,typecheck/apps/js,typecheck/apps/wasm,task/editable-plans,browser/lab-graphs,task/languages` passed 28/28. Mid passed 102 checks in each mode, the language and Workbench group passed 15 in each mode, and Chromium exercised all three standalone pages. Both API guides ran five JavaScript blocks apiece.

### What didn't work

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base e592c86 --suites task/editable-plans` passed, but increasing the evaluator budget did not resolve four comparisons. The exact result was `step limit 200000` for both sides of my-analysis/f calls 2, 27, 37 and 39. Saved diagnostics in sources/comparison.txt and the verdict in sources/diagnose.txt.

### What I learned

A fresh derived control reused all 400 steps. Disabling only the late fold reused 200 and executed 150. Disabling both increased aggregate image size by 212 bytes, while individual edits increased size by 52 and 24. Eight projects grew only for the joint edit.

### What was tricky to build

The standard function checker skips missing functions. Added an explicit entry-presence assertion before comparing results. Each variant had 3,316 agreements and four unresolved calls. The latter all have negative loop increments and would need millions of iterations to wrap.

### What warrants a second pair of eyes

The evidence measures this corpus, seed and revision. It supports a decision to check interactions and provides no elapsed-time recommendation. The elapsed times in Gate logs include scheduling and unrelated checks.

### What should be done in the future

Collect the integrated checkpoint's final verdict. Use the timing scheduler if evaluating a production optimization policy later.

### Code review instructions

Compare scripts/06-compare-plans.mjs and sources/comparison.txt. The size arrays are ordered control, early off, late off, both off. Compare apps/typed/corpus/my-analysis/main.typed with the flagged arguments.

### Technical details

`npm run -s gate -- unlink` removed local links before `npm run -s gate -- checkpoint --base e592c86` submitted r6462. The follow-up experiment temporarily linked only the ticket suite, then unlinked it. No compiler files changed after ac871fa.

## Step 6 — Accept plan values at compiler boundaries

While the integrated checkpoint was running, the user clarified the priority of simplicity. The measurements and previous migration table are in fb185a7.

### Prompt Context

See Step 1 for the request.

> no  backwards compatibility btw, we can just cut shit off. simplicity, elegance, composability, strong cohesive core, that's the key

I reconsidered the remaining ways to select a plan. Keeping parsing in the compiler had no technical benefit.

### What I did

Removed TypedPipeline, resolvePlan, MidPlanChoice and mid.plan. No aliases remain. The Typed compiler takes Pipeline. Mid frontends and replay take MidPlan. The graph input and its declared help now agree. CLI, corpus and browser clients resolve text and records before calling the compiler.

### Why

The original union joined four different caller representations. It let the graph carry either executable definitions or input that could only become a definition later. Separate decoding from evaluation. The compiler now has one input shape per scheduler.

### What worked

The ten guide examples and the four-way corpus study ran again. Comparing the diagnostic rows with sources/comparison.txt produced no differences. The rerun of the browser harness again exercised the standalone pages.

### What didn't work

The first attempt to generate the migration script failed before the shell ran with `ReferenceError: pipeline is not defined`. The JS template interpolated a TypeScript diagnostic. Rewrote the string replacement and saved the working migration as scripts/07-plan-values.py. The earlier probe `rg -n 'pipeline|passes' apps/typed/test/cli.test.ts` returned `rg: apps/typed/test/cli.test.ts: IO error for operation on apps/typed/test/cli.test.ts: No such file or directory (os error 2)`.

### What I learned

The Workbench already knows which plan it selected. It can enumerate that plan's occurrences itself. It no longer needs a second collection of live handles on the compiler result.

### What was tricky to build

An interactive compiler receives serialized names, while its replay owner must compare actual pass references. Derivation shares the implementation identities even when a browser creates a new variant every time.

### What warrants a second pair of eyes

Review the choice of baseline for Wasm and standard for C, JS and Elixir. Check the CLI and corpus delimiters and the browser setting boundary. Shared overrides must not mutate presets.

### What should be done in the future

Finish the focused rerun and submit a new full checkpoint because the original checkpoint covered the earlier compiler signatures.

### Code review instructions

Read apps/typed/src/passes/pipelines.ts next to apps/workbench/src/typed/compiler.ts. Inspect the JS cache by passing mid.standard, mid.baseline and an editable plan. Then read the simplified Mid replay call.

### Technical details

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base e592c86 --suites test/packages/mid,typecheck/packages/mid,typecheck/packages/backend,typecheck/apps/js,typecheck/apps/workbench,typecheck/apps/wasm,typecheck/apps/elixir,typecheck/apps/c,typecheck/tools/bench-js,test/apps/typed,typecheck/apps/typed,task/languages,task/editable-plans,browser/lab-graphs` is the focused rerun. The previous suite links were active for this request and removed before the native checkpoint.

## Step 7 — Qualify the caller boundaries

The direct compiler inputs landed in 3d60087. The earlier integrated request was still running, so I submitted a new checkpoint on this revision.

### Prompt Context

See Step 1 for the request.

This step verifies the user-facing ways of defining a pipeline after removing the string and record unions.

### What I did

Added scripts/08-typed-clients.mjs to gate/82-plans.ts. It checks discovery, named selection, an explicit pass sequence and a corpus run with both styles. Captured the output in sources/typed-clients.txt.

### Why

Compiler tests that now construct a plan directly would miss a broken CLI parser or corpus driver.

### What worked

The focused request in Step 6 passed all 41 items including the browser and 102 Mid tests per mode. `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base e592c86 --suites task/editable-plans` passed with the client check added. For constants both O1 and cfg:fold:dce gave 40 agreements out of 40.

### What didn't work

`npm run -s gate -- checkpoint --base e592c86` for ac871fa ended with `SUPERSEDED by r6549`. It had settled 2,805 items. This is a partial record only. The same command for 3d60087 submitted r6549 for 4,801 items.

### What I learned

A second run of the comparison after removing external selector formats reproduced every recorded project delta and evaluator result.

### What was tricky to build

The CLI separates names with commas. The corpus driver uses commas between configurations and colons within a configuration. Both now construct equivalent plan values.

### What warrants a second pair of eyes

Check the ticket's declared Gate inputs and ensure no imported project can provide a callback. The Workbench accepts a validated preset and declared step IDs.

### What should be done in the future

Use the final remote verdict for the release decision. The focused comparison is an experiment, not a gate threshold for image size.

### Code review instructions

Read apps/typed/src/cli.ts and apps/typed/scripts/corpus.ts. Compare the commands in scripts/08-typed-clients.mjs. The earlier integrated log is sources/combined.log.

### Technical details

Unlinked local Gate configuration after each focused request. `git diff --exit-code 3d60087 -- apps packages tools` showed no changes to the tested compiler files.

## Step 8 — Check the aggregate verdict and a 256-bit extension

The last caller check was committed as `ac318f2`. The native checkpoint `r6549` finished after 53 minutes and 47 seconds. Its per-item ledger has no new test failures but the verdict is FAIL on the two JS mode count requirements. I started a dedicated rerun.

### Prompt Context

See Step 1 for the request.

The subsequent Ethereum request also provided a second use of the shared optimization infrastructure independent of Mid.

### What I did

Read `sources/final.log` and ran `npm run -s gate -- log r6549 test/apps/js@x64`. Submitted `npm run -s gate -- checkpoint --base e592c86 --suites test/apps/js` as r6620. Ran `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base e592c86 --suites task/word256` for the word arithmetic extension.

### Why

Aggregate minimums protect against missing tests even when every reported pass is valid. An isolated rerun distinguishes per-test failures from a count discrepancy. No minimum was changed.

### What worked

Gate listed 4,674 passes and 127 allowed known failures across 4,801 required items. The word probe passed both modes, reducing 36 values to 16 and reusing all eight results.

### What didn't work

`npm run -s gate -- checkpoint --base e592c86` failed with `test/apps/js/checks-on on uu: 458 passed, expected at least 493` and the same count on bling. Job j6569 includes interrupted batch records and j6619 contains a second group of batches. This is evidence of split execution, not a proved root cause.

### What I learned

A second IR used the same pipeline and occurrence operations with BigInt attrs. Truncating wide modular intermediates too early gives zero in both probe cases instead of one and two.

### What was tricky to build

Separated the JavaScript-only rerun from the new EVM checkpoint by assigning the latter its ticket name as the Gate task. These are distinct milestones.

### What warrants a second pair of eyes

Check both mode counts in the targeted rerun and compare with the independently planned workspace checkpoint.

### What should be done in the future

Record the actual rerun verdict. The EVM implementation and its external qualification are tracked by CTK-EVM-001.

### Code review instructions

See `gate/83-word256.ts` and `scripts/09-word256.mjs`. Read the ledger and aggregate checks separately at the end of `sources/final.log`.

### Technical details

The reference compiler files are unchanged since `3d60087` for this migration. The subsequent private EVM app has no dependency edge from JavaScript.
