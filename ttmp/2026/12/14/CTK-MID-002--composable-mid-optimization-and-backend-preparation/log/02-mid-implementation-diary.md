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
RelatedFiles: []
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

