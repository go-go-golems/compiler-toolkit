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
