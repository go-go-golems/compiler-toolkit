---
Title: Design and implementation diary
Ticket: CTK-ARCH-003
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Design decisions and implementation handoff for CTK-ARCH-003."
LastUpdated: 2026-12-14T11:11:49.148121336-05:00
WhatFor: "Track work and decisions for CTK-ARCH-003."
WhenToUse: "When starting the work, integrating a change or reviewing results."
---

# Design and implementation diary

## Step 1 — Investigate the current implementation and scope CTK-ARCH-003

Coordinate the six migrations and evaluate whether a compiler can share infrastructure without surrendering its own execution model. The same public stage inventory can describe different dependency graphs. The coordinator needs to distinguish declared edges from recorded execution.

### Prompt Context

**User prompt (verbatim)**

> Ok,c reate the tickets, and for each ticket Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>  (if you already have enough info, and let room for things changing as things get implemented).

**Interpretation.** Prepare an intern guide and leave implementation work open.

**Intent.** Make the migration actionable while allowing new evidence to change the design.

### What I did

Created the ticket with `docmgr ticket create-ticket` and the design and log with `docmgr doc add`. Inspected `packages/toolkit/src/index.ts` and `packages/mid/src/program.ts` at `6e5cf36`. Added the planned work through `docmgr task add`.

### Why

Coordinates the other six tickets. Start with the audit.

### What worked

The source-loading probe on Node v24.18.0 returned one stage name, empty help and zero runs. Python parsed YAML successfully. Running `node --conditions=ctk-source "$T/scripts/01-inspection.mjs"` with T set to this ticket recorded 9 and 7 cold stages in `sources/inspection.json`.

### What didn't work

Names, summaries and run counts alone could not distinguish two graphs whose dependencies differ. No execution failure occurred.

### What I learned

The same public stage inventory can describe different dependency graphs. The coordinator needs to distinguish declared edges from recorded execution.

### What was tricky to build

The implementation boundary spans more than one ticket. Use the two counterexample graphs to evaluate the need for public dependency inspection.

### What warrants a second pair of eyes

Use the two counterexample graphs to evaluate the need for public dependency inspection.

### What should be done in the future

Reconfirm branch ownership and baseline before integrating the first child.

### Code review instructions

Start at `packages/toolkit/src/index.ts`. Follow the example in the guide to the observable result. Check the listed contracts against the actual implementation base.

### Technical details

Baseline `6e5cf361409a02378b505edd2fff0d45f5a76f5d`. This step changes documentation and records evidence only. No compiler implementation or conformance verdict is implied.

## Step 2 — Validate the guide and send it to reMarkable

I checked the source references and ticket structure, then uploaded this guide as its own numbered PDF. The design and implementation tasks have separate completion criteria.

### Prompt Context

See Step 1 for the request. This step covers guide delivery.

### Evidence and commits

`docmgr doctor --ticket CTK-ARCH-003 --stale-after 30` passed. The parent ticket's `scripts/02-check-guides.py` checked paths, relations, document structures and retained observations. The source baseline is `6e5cf36`. No compiler code or commit was part of this documentation handoff.

```text
OK: uploaded 01 CTK-ARCH-003 Composable compiler architecture.pdf -> /ai/2026/12/14/CTK-ARCH-003
```

### Noteworthy decisions or failures

The cloud upload succeeded. Physical synchronization was not checked. No production implementation was tested in this step.

### Remaining requirements and next action

Reconfirm branch ownership and baseline before integrating the first child. See [tasks](../tasks.md) for the planned implementation.

## Step 3 — Assign the integration work and revise the authoring contract

I pinned the seven guides on a shared branch, assigned code ownership and reviewed the first API with the user. The review changed how callers inspect a graph.

### Prompt Context

> Ok, impement, parallelize if you want, and have the agents commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

> does that lead you to revise your approach? and can we maybe make this a clear document in the repo so that it gets applied when designing / refactoring APIs?

> so does "mid" play a special role as an IR in the compiler, or is it just an IR like any other that happens to be really fleshed out?

> alright, revise the docs accordingly, and then lets go

### What I did

Committed the handoff as `207a9bd` and assigned compiler construction, Mid strategy and language/runtime work to independent worktrees. Integration owns CORE, LAB and the parent. Added an API design guide and linked it from the contributor instructions and both READMEs.

### Why

A record describing a stage separated the author from its docs and behavior. A stage handle unifies them. The UI still needs a serializable snapshot.

### What worked

The first Gate submission contacted both hosts. The early failure reproduced an observable compiler bug. See CTK-CORE-001.

### What didn't work

`git switch -c ctk-arch/integration` initially reported `fatal: cannot lock ref 'refs/heads/ctk-arch/integration': unable to create directory for .git/refs/heads/ctk-arch/integration`. `npm run -s gate -- hosts` reported `gate: ssh to manuel@uu.local failed (exit 255): ssh: Could not resolve hostname uu.local: Name or service not known`. `npm run -s gate -- plan test --base 207a9bd` reported `error: unable to create temporary file: Read-only file system`. Repeating with access to the protected Git metadata and host network worked.

### What I learned

The existing Documented base, fragment vocabulary and parameter controls cover most of the design.

### What was tricky to build

The first interface used detached records. We revised that before the browser became a client.

### What warrants a second pair of eyes

Check that a stage listing leaves computation counters unchanged and that callbacks stay in the worker.

### What should be done in the future

Integrate each change at a committed boundary and compare client behavior with the matrix.

### Code review instructions

Read `AGENTS.md` and `packages/toolkit/docs/api-design.md`. Follow the examples from arithmetic through dependency invalidation.

### Technical details

The source baseline is `6e5cf36`. Branches `ctk-arch/{compiler,mid,languages}` start at `207a9bd`.
