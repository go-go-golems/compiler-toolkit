---
Title: Design and implementation diary
Ticket: CTK-COMPILER-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Design decisions and implementation handoff for CTK-COMPILER-001."
LastUpdated: 2026-12-14T11:11:54.797784888-05:00
WhatFor: "Track work and decisions for CTK-COMPILER-001."
WhenToUse: "When starting the work, integrating a change or reviewing results."
---

# Design and implementation diary

## Step 1 — Investigate the current implementation and scope CTK-COMPILER-001

Declare typed outputs, edit inputs and named routes for four different compilers on one stage graph. An output should demand only the stages it needs. The Typed and image graphs already expose names, but a description cannot recover dependency edges from names.

### Prompt Context

**User prompt (verbatim)**

> Ok,c reate the tickets, and for each ticket Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>  (if you already have enough info, and let room for things changing as things get implemented).

**Interpretation.** Prepare an intern guide and leave implementation work open.

**Intent.** Make the migration actionable while allowing new evidence to change the design.

### What I did

Created the ticket with `docmgr ticket create-ticket` and the design and log with `docmgr doc add`. Inspected `packages/toolkit/src/stages.ts` and `packages/toolkit/src/replay.ts` at `6e5cf36`. Added the planned work through `docmgr task add`.

### Why

Uses CORE contracts. Supplies declarations to LANG and LAB.

### What worked

The current implementation gave a concrete comparison for the design. An output should demand only the stages it needs. The Typed and image graphs already expose names, but a description cannot recover dependency edges from names.

### What didn't work

No command failure during this design investigation. The migration has not been run.

### What I learned

An output should demand only the stages it needs. The Typed and image graphs already expose names, but a description cannot recover dependency edges from names.

### What was tricky to build

The implementation boundary spans more than one ticket. Check that the declaration never executes a target to discover its shape.

### What warrants a second pair of eyes

Check that the declaration never executes a target to discover its shape.

### What should be done in the future

Implement Typed and Halide first and test whether their common descriptor is sufficient for Query and miniKanren.

### Code review instructions

Start at `packages/toolkit/src/stages.ts`. Follow the example in the guide to the observable result. Check the listed contracts against the actual implementation base.

### Technical details

Baseline `6e5cf361409a02378b505edd2fff0d45f5a76f5d`. This step changes documentation and records evidence only. No compiler implementation or conformance verdict is implied.

## Step 2 — Validate the guide and send it to reMarkable

I checked the source references and ticket structure, then uploaded this guide as its own numbered PDF. The design and implementation tasks have separate completion criteria.

### Prompt Context

See Step 1 for the request. This step covers guide delivery.

### Evidence and commits

`docmgr doctor --ticket CTK-COMPILER-001 --stale-after 30` passed. The parent ticket's `scripts/02-check-guides.py` checked paths, relations, document structures and retained observations. The source baseline is `6e5cf36`. No compiler code or commit was part of this documentation handoff.

```text
OK: uploaded 03 CTK-COMPILER-001 Declarative compiler construction.pdf -> /ai/2026/12/14/CTK-ARCH-003
```

### Noteworthy decisions or failures

The cloud upload succeeded. Physical synchronization was not checked. No production implementation was tested in this step.

### Remaining requirements and next action

Implement Typed and Halide first and test whether their common descriptor is sufficient for Query and miniKanren. See [tasks](../tasks.md) for the planned implementation.
