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
