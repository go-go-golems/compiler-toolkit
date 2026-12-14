---
Title: Mid implementation diary
Ticket: CTK-MID-002
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/backend/src/compile.ts
      Note: Required and optional native phases
    - Path: repo://packages/backend/test/local-mid.test.ts
      Note: Target preparation and clone isolation
    - Path: repo://packages/mid/src/opt/pipeline.ts
      Note: Fluent strategies and replay owner
    - Path: repo://packages/mid/test/opt.test.ts
      Note: Differential and instrument fixtures
    - Path: repo://ttmp/2026/12/14/CTK-MID-002--composable-mid-optimization-and-backend-preparation/scripts/02-cost.mjs
      Note: Measurement method
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-14T12:06:11.327118156-05:00
WhatFor: ""
WhenToUse: ""
---

# Mid implementation diary

## Step 1 — Capture the ordering contract before editing it

The last clean commit was `207a9bd`. The optimizer has a module pass whose after-hook runs a sequence per callee. Instrumentation can skip the module pass altogether. Its fallback walks functions in declaration order. This distinction and conditional continuations both matter to a strategy editor.

### Prompt Context

**User request (verbatim)**

> Ok, impement, parallelize if you want, and have the agents commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

**Interpretation.** Implement CTK-MID-002 in the worktree `/tmp/ctk-arch-mid`. The languages worker owns the Elixir source and will consume this branch's public optimizer API.

**Intent.** Make optional Mid transforms editable and explainable without altering target obligations or granting new language assumptions.

### What I did

- Read the ticket design, repository rules, toolkit manual and design notes, Gate guide and feature playbook.
- Installed the workspaces with `npm install --offline --ignore-scripts --no-audit --no-fund`. It added 36 packages.
- Reviewed `packages/mid/src/opt/{pipeline,util,inline}.ts` and toolkit pass, instrument and replay code. A Node import probe under `--conditions=ctk-source` printed `function function function` for `tk.changes`, `tk.replay` and `tk.pipeline`.
- Extracted the existing inlined-loop fixture in `packages/mid/test/opt.test.ts`. The new test records enclosing actor, target, order and LICM outcome with `tk.instrument`. It uses the existing differential oracle for both choices.

### Why

Pass names repeat. Reconstructing the schedule from `OPT_PASSES` would erase the distinction between the entry GVN and the GVN that runs after LICM changes a function.

### What worked

The existing fixture pairs a changing loop with a straight-line callee. No additional runtime or interpreter harness was needed.

### What didn't work

`npm run -s gate -- plan test --base 207a9bd | head -16` initially failed at `git -C /tmp/ctk-arch-mid add -A` with `error: unable to create temporary file: Read-only file system` and `fatal: updating files failed`. Retrying with permission to write the shared Git metadata produced a two-item plan.

### What I learned

C authorizes memory UB and supplies linked global data. JS makes a separate decision to optimize after lowering. Wasm goes directly from validation and translation to the backend. Elixir inserts precise roots before optimization. These four choices belong to the respective frontends.

### What was tricky to build

A post-pass trace finishes cleanup before reporting completion of inline. A test that recorded only pass names would miss a change from callee-first to module order.

### What warrants a second pair of eyes

Check that toolkit instrument suppression still triggers fallback cleanup once for each function.

### What should be done in the future

Use the captured behavior to test strategy edits and replay, then isolate native preparation.

### Code review instructions

Read `inlineLoop` in `packages/mid/test/opt.test.ts`, then compare the expected parent paths to `inlineCalls` and `optimizeMid`.

### Technical details

The three calls exercise zero iterations, positive inputs and negative inputs. Machine bytes are unrestricted. The expected traces describe the optimizer scheduling contract only.

Gate via `npm run -s gate -- test --base 207a9bd --detach` and `npm run -s gate -- wait r6162` passed on tree `13257a73e7e79ba4`. Gate ran all 23 items. Mid reported 94 checks in each mode and a successful type check.
## Step 2 — Make one editable schedule executable and replayable

**Commit (baseline test)** `96b8287`. Gate confirms the same order under the rewritten implementation. The standard plan and the editor now share actual toolkit pass execution.

### Prompt Context

Same implementation request as Step 1. The coordinator relayed the additional direction to use fluent builders, build-time fragments, runtime callbacks and contextual documentation. A list of raw edit records would have prevented trusted callers from inserting real toolkit passes.

### What I did

- Built `midStrategy` around optional slot objects. It supports before, after, replace and disable, builds fragments with `use`, binds a validated numeric parameter with `configure` and records completion and skip events. Documentation and controls use toolkit facilities.
- Exported the existing `Documented` class as a value in `packages/toolkit/src/index.ts` for the builder. A minimal source import probe checked that a documented pass was an instance and that an integer parameter returned its default. It printed `true 1`. The coordinator covers shared toolkit validation and the manual.
- Reused `tk.changes` for conditional scheduling and `tk.replay` for the boundary between cleanup and function visits. Whole-program facts are copied into the owner. Global escapes are recomputed per working module.
- Added an editable example to `packages/mid/README.md` and differential, skip, documentation, validation, replay and trap cases in the existing Mid test harness.

### Why

A pipeline edit by pass name would remove multiple GVN occurrences. The Mid schedule needs a slot per occurrence, a predicate per continuation and an inline fallback. Analyses, rewrites, parameter validation and replay already exist in the toolkit.

### What worked

`npm run -s gate -- test --base 207a9bd --suites test/packages/mid,typecheck/packages/mid --detach` and `npm run -s gate -- wait r6184` passed on tree `fe21337c561051b6`. Gate ran 23 items, 98 tests per mode, and a successful type check. The late edit avoided the inline region and used one clone instead of the initial run's two. A zero ordinary inline limit preserved both calls in the test module.

### What didn't work

No failures in this targeted run. The suite filter left toolkit and downstream checks for the milestone run.

### What I learned

A false result from `tk.changes` alone cannot distinguish skipped work. The observer also uses the toolkit's after hook. The batch path avoids instrumentation when nobody asks for evidence.

### What was tricky to build

A continuation can contain multiple passes. An inserted child must read the original head's change flag, even after intervening children did nothing. The insertion logic preserves this grouping. A disabled head suppresses its children. A skipped inline invokes fallback cleanup regardless.

### What warrants a second pair of eyes

Custom passes are trusted to preserve linker facts. Captured mutable state in a custom prefix pass is invisible to pass identity comparison. Use `clear()` after changes to that state.

### What should be done in the future

Measure the retained boundary with actual compilation and target costs on uu. Keep native preparation independent of the strategy.

### Code review instructions

Start with `schedule`, `sequence`, `inlineRegion` and `functionRegion` in `packages/mid/src/opt/pipeline.ts`. Follow the same region objects into `midOptimizer` and check the edited/module isolation tests in `packages/mid/test/opt.test.ts`.

### Technical details

The IR owner retains one checkpoint. A late edit runs the whole function region. A changed inline parameter or cleanup operation invalidates the prefix. Changes to the input's tracked revision clear retained checkpoints. Changes to metadata or heap policy require a new owner.

## Step 3 — Isolate the target phases and declare each client's choice

The implementation moved target preparation into `nativePreparation`. This returns a toolkit pipeline, which can be inspected without compiling a program. The compiler constructs its own required pipeline on every invocation. Each target still operates on a private IR.

### Prompt Context

Same prompt as Step 1. The goal is to make actual pass choices available without losing memory permissions or required target behavior.

**Commit (code)** `0fd11f6` — `feat(mid): make the native pass schedule editable and replay inline cleanup`.

**Commit (code)** `a88dcbd` — `feat(backend): separate native preparation and route per-client Mid strategies`.

**Coordinated change** `bd8bec9` in the languages worktree includes the Elixir compiler graph, fresh roots and a custom strategy test.

### What I did

- Added `nativePreparation(opts)` in `packages/backend/src/compile.ts`. Each phase is a toolkit pipeline. Mandatory legalization and checked bounds insertion remain available with optimization off. The compiler verifies after each phase and reports both check phases together in its existing timing map. The x64 streaming route reuses baseline preparation.
- Kept C's specializer and collector preservation before the optimizer. Dead-function removal and root placement still follow it. C controls the linker facts.
- Updated JS tiering and whole-program preparation. The standard result can be shared. Custom strategies bypass the shared cache because builders and observer callbacks can change.
- Added explicit opt-in to the Wasm compiler after validation and translation. The default route still goes straight to the backend.
- Linked the ticket setup with `npm run -s gate -- link ttmp/2026/12/14/CTK-MID-002--composable-mid-optimization-and-backend-preparation/gate` for focused integration checks and the isolated timing family.

### Why

The native backend has a linear sequence after target selection, so toolkit pipelines express its full ordering. There is no need for another conditional scheduling layer. A mandatory pass must remain independent of optional Mid editing.

### What worked

`npm run -s gate -- wait r6208` passed all 25 items on tree `e2b8d74845eaaf85`. Backend tests passed in both modes with 32 each. Backend, C, JS and Wasm type checks and the new policy suite succeeded. The target test ran checked native preparation on private x64 and AArch64 clones, reversing the target order and checking that the source retained its pointer and no checks.

### What didn't work

- The first `npm run -s gate -- test --base 207a9bd --suites test/packages/backend,mid/policies,typecheck/apps/c,typecheck/apps/js,typecheck/apps/wasm,typecheck/packages/backend --detach` ended with `gate: uu unreachable: ssh: connect to host uu.local port 22: Connection timed out`. Repeating that command succeeded as `r6208`.
- `git diff --cached --check` previously warned `ttmp/2026/12/14/CTK-MID-002--composable-mid-optimization-and-backend-preparation/log/02-mid-implementation-diary.md:129: new blank line at EOF.` Appending this diary entry removed the trailing blank. Subsequent staged checks must be clean.
- A lookup of a potential program test with `rg 'program\(' packages/mid/test/program.test.ts -n` returned `rg: packages/mid/test/program.test.ts: IO error for operation on packages/mid/test/program.test.ts: No such file or directory (os error 2)`. Used the real builder example in `packages/backend/test/tail-plan.test.ts`.

### What I learned

The original JS Boolean and a new strategy had overlapping meaning. The follow-up removes the Boolean in JS and migrates the CLI and corpus caller. For C the two settings have distinct scope because the outer phase also removes unreachable functions. A search across `apps`, `tools` and `packages` found no other JS caller using that Boolean. The Workbench retains its own project setting.

### What was tricky to build

The old timing report used one `checks` key with two verified stages. The lap timer accumulates values by name, so both new stages can keep the original key.

### What warrants a second pair of eyes

Review `prepareWhole` ownership assumptions. Baseline and standard results are borrowed. Engines that mutate a program must clone its IR before preparation.

### What should be done in the future

Confirm combined frontend and backend correctness on the coordinator's integration checkpoint. Avoid scheduling a second copy of the large downstream suite.

### Code review instructions

Read the new test in `packages/backend/test/local-mid.test.ts`, then the two `mid-strategy.test.ts` files under JS and Wasm, and C's new `compile.test.ts` case. Compare `apps/elixir/src/mid/lower.ts` in the integration tree for the opposite root order.

### Technical details

The ticket's `gate/78-mid.ts` supplies `mid/policies` for a focused check of frontend choices. Its timing replacement only applies to a linked ticket worktree. Mid changes are qualified on the coordinator's full native integration plan.

**Follow-up validation.** `npm run -s gate -- test --base 207a9bd --suites mid/policies,typecheck/apps/js --detach` submitted `r6317`. The initial `npm run -s gate -- wait r6317` reported `gate: no forwarded socket from manuel@uu.local after 15 s:`. Repeating the wait command confirmed the policy suite and JS type check both passed on tree `7e74e5ae0ea8deb0`.
