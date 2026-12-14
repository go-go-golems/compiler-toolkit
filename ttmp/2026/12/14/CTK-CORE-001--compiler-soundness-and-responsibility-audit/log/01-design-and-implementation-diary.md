---
Title: Design and implementation diary
Ticket: CTK-CORE-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Design decisions and implementation handoff for CTK-CORE-001."
LastUpdated: 2026-12-14T11:11:53.524016174-05:00
WhatFor: "Track work and decisions for CTK-CORE-001."
WhenToUse: "When starting the work, integrating a change or reviewing results."
---

# Design and implementation diary

## Step 1 — Investigate the current implementation and scope CTK-CORE-001

Audit mutation, clone isolation, inlining, verification and pass preconditions, then move demonstrated safety obligations to their owners. Module.clone remaps IR values but a side table can keep the same mutable payload. A clone alone cannot guarantee isolation.

### Prompt Context

**User prompt (verbatim)**

> Ok,c reate the tickets, and for each ticket Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>  (if you already have enough info, and let room for things changing as things get implemented).

**Interpretation.** Prepare an intern guide and leave implementation work open.

**Intent.** Make the migration actionable while allowing new evidence to change the design.

### What I did

Created the ticket with `docmgr ticket create-ticket` and the design and log with `docmgr doc add`. Inspected `packages/toolkit/src/function.ts` and `packages/toolkit/src/value.ts` at `6e5cf36`. Added the planned work through `docmgr task add`.

### Why

Start on the integration base. Supply ownership rules to COMPILER, MID and RUNTIME.

### What worked

Running `node --conditions=ctk-source "$T/scripts/01-alias.mjs"` with T set to this ticket recorded distinct value keys and a shared payload in `sources/alias.json`.

### What didn't work

The proposed assumption of fully isolated side data failed on the small clone example. Replacing the entry kept the source intact.

### What I learned

Module.clone remaps IR values but a side table can keep the same mutable payload. A clone alone cannot guarantee isolation.

### What was tricky to build

The implementation boundary spans more than one ticket. Separate key remapping from payload ownership in clone and replay tests.

### What warrants a second pair of eyes

Separate key remapping from payload ownership in clone and replay tests.

### What should be done in the future

Reproduce the two tail-transfer cases against the current inliner and audit callers of noinline.

### Code review instructions

Start at `packages/toolkit/src/function.ts`. Follow the example in the guide to the observable result. Check the listed contracts against the actual implementation base.

### Technical details

Baseline `6e5cf361409a02378b505edd2fff0d45f5a76f5d`. This step changes documentation and records evidence only. No compiler implementation or conformance verdict is implied.

## Step 2 — Validate the guide and send it to reMarkable

I checked the source references and ticket structure, then uploaded this guide as its own numbered PDF. The design and implementation tasks have separate completion criteria.

### Prompt Context

See Step 1 for the request. This step covers guide delivery.

### Evidence and commits

`docmgr doctor --ticket CTK-CORE-001 --stale-after 30` passed. The parent ticket's `scripts/02-check-guides.py` checked paths, relations, document structures and retained observations. The source baseline is `6e5cf36`. No compiler code or commit was part of this documentation handoff.

```text
OK: uploaded 02 CTK-CORE-001 Compiler soundness and responsibility audit.pdf -> /ai/2026/12/14/CTK-ARCH-003
```

### Noteworthy decisions or failures

The cloud upload succeeded. Physical synchronization was not checked. No production implementation was tested in this step.

### Remaining requirements and next action

Reproduce the two tail-transfer cases against the current inliner and audit callers of noinline. See [tasks](../tasks.md) for the planned implementation.

## Step 3 — Reproduce a lost continuation and put the guard in Mid

I requested both possible tail transfers through a normal call with a visible addition after it. The result distinguishes returning to the caller from returning out of it.

### Prompt Context

> Ok, impement, parallelize if you want, and have the agents commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

This is the legality check assigned to CORE in the parent plan.

### What I did

Built a Mid program directly and forced an inline request. Moved the guard to the callee body used by the inliner. Removed the Wasm frontend workaround. Added execution coverage for a relocated root across a forwarding call.

### Why

A copied tail transfer cannot reach the new continuation. Only the inliner knows which body will be copied.

### What worked

Gate `r6175` ran 8 run tests per mode on both hosts and 93 Mid tests per mode on x64. The relocation test was added after this run.

### What didn't work

`npm run -s gate -- test --base 207a9bd --suites test/packages/run,test/packages/backend --detach` followed by `npm run -s gate -- wait r6165` produced `4 !== 104` on the direct and indirect tests. `npm run -s gate -- wait r6175` also reported a separate selector issue. `npm run -s gate -- log r6175` showed `error TS2345: Argument of type 'string' is not assignable to parameter of type 'OpNames<…>'` in A64 and x64 selectors after I removed the casts.

### What I learned

A frontend annotation had protected some clients. Constructing a Mid program directly exposed the missing precondition. The existing collector reachability analysis already follows these transfers.

### What was tricky to build

Test the callee snapshot before copying any values. An unconditional always-inline request still cannot override this semantic restriction.

### What warrants a second pair of eyes

Verify both self-inlining and a forced nonrecursive copy. Check that a live root is reloaded from its updated slot.

### What should be done in the future

Complete the selector typing work and check downstream Wasm and Elixir suites.

### Code review instructions

Start in `packages/run/test/tail.test.ts` and follow the `candidate` test in `packages/mid/src/opt/inline.ts`.

### Technical details

Initial test snapshot `43e4618542871881`. Guarded test snapshot `6e9f694b998945c3`.

## Step 4 — Check analysis invalidation, side data and selector types

The shared lowering remains typed across its callback and return value. I documented which data a replayed module owns and how revision-based analyses respond to edits.

### Prompt Context

Continuing Step 3.

### What I did

Removed three whole-lowering casts. Constrained the two generated instruction keys at the point where `Lowering.op` validates them. Added cache and replay tests, a negative type case and a responsibility matrix.

### Why

A caller that generates an instruction name still needs type-checking of the destination and callback.

### What worked

Gate r6193 passed all three typechecks and the backend and run tests, including the new relocation test.

### What didn't work

`npm run -s gate -- wait r6193` failed under checks with `h value %x (param) has no '0'`. Analysis results are guarded by a proxy in checks mode. Comparing the resulting object by identity was wrong. I changed the test to observe the operand kind. `git merge --no-edit b465ccd` reported `Your local changes to the following files would be overwritten by merge` for guide.md and types.test.ts. I committed the scoped work before merging.

### What I learned

An analysis that returns an object can give its caller a guard with different identity. Cache dependency can be checked directly via callback counts.

### What was tricky to build

An edge redirect must invalidate ordinary analyses as well as CFG analyses. The test independently checks both counts and actual run results.

### What warrants a second pair of eyes

Review the two dynamic name assertions. Generated names still go through source.opNamed.

### What should be done in the future

Recheck the combined tree in both modes and against package declarations.

### Code review instructions

Read the audit table in the design guide, then follow the new tests in blocks, replay and types.

### Technical details

Step 3 commit `bec7bdb`. The API guide landed in `ab3f08b`. The Documented export conflict was resolved by keeping the compiler branch ordering, `bc9efba`.

## Step 5 — Qualify the shared contracts against packaged declarations and QuickJS

The combined toolkit tests now cover the two checks modes, distribution build and embedded JavaScript engine.

### Prompt Context

Continuing the implementation request in Step 3.

### What I did

Committed the selector and analysis changes in `2723d20`. Kept the replay alias check portable in `76eab64`. Collected the [focused Gate receipt](../../CTK-LAB-002--universal-compiler-workbench/sources/slots-01.log).

### Why

The compiler can run on a host with a deliberately small assertion library. Tests for independence must work there as well.

### What worked

The Gate test on tree `5131abd719078292` passed 51 of 51 items. It covered 80 toolkit tests and 100 Mid tests per mode, 40 Typed tests, four typechecks, distribution and QuickJS.

### What didn't work

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 207a9bd --suites task/languages,typecheck/apps/workbench,typecheck/packages/workbench,definitions/dist,definitions/quickjs,test/packages/toolkit` reported `definitions/quickjs on laptop: exited 1`. The job log said `FAIL a branch replaces side data on remapped keys and edits its own plain metadata` and `not a function`. Its assert shim lacks `notEqual`. The portable assertion is `assert.ok(result !== source)`.

### What I learned

The alias test needs two checks. Replacing side data in one branch must leave the source unchanged. Mutating a shared payload would still be visible across owners.

### What was tricky to build

A guarded result can be a proxy. Equality of a returned analysis object's identity says little about whether recomputation was necessary.

### What warrants a second pair of eyes

Review the ownership table at the end of the guide and the tail-transfer regression with a nontrivial continuation.

### What should be done in the future

Keep future selector naming casts at the generated key. Revisit the inlining restriction only with a specified translation of tail continuations.

### Code review instructions

Start at `packages/toolkit/test/replay.test.ts` and `packages/run/test/tail.test.ts`, then inspect the selectors in the backend and run the affected Gate event.

### Technical details

The [initial receipt](../../CTK-LAB-002--universal-compiler-workbench/sources/local-01.log) recorded 20 of 21 items passing. The parent owns the combined checkpoint.
