---
Title: Design and implementation diary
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
Summary: "Design decisions and implementation handoff for CTK-MID-002."
LastUpdated: 2026-12-14T11:11:56.121099694-05:00
WhatFor: "Track work and decisions for CTK-MID-002."
WhenToUse: "When starting the work, integrating a change or reviewing results."
---

# Design and implementation diary

## Step 1 — Investigate the current implementation and scope CTK-MID-002

Expose editable Mid strategies while preserving conditional execution, semantic permissions and mandatory backend preparation. Inlining changes whole-program facts. A replay checkpoint cannot safely reuse a fact that refers to another module copy.

### Prompt Context

**User prompt (verbatim)**

> Ok,c reate the tickets, and for each ticket Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>  (if you already have enough info, and let room for things changing as things get implemented).

**Interpretation.** Prepare an intern guide and leave implementation work open.

**Intent.** Make the migration actionable while allowing new evidence to change the design.

### What I did

Created the ticket with `docmgr ticket create-ticket` and the design and log with `docmgr doc add`. Inspected `packages/mid/src/opt/pipeline.ts` and `packages/mid/src/opt/util.ts` at `6e5cf36`. Added the planned work through `docmgr task add`.

### Why

Uses CORE legality findings and coordinates root placement with RUNTIME.

### What worked

The current implementation gave a concrete comparison for the design. Inlining changes whole-program facts. A replay checkpoint cannot safely reuse a fact that refers to another module copy.

### What didn't work

No command failure during this design investigation. The migration has not been run.

### What I learned

Inlining changes whole-program facts. A replay checkpoint cannot safely reuse a fact that refers to another module copy.

### What was tricky to build

The implementation boundary spans more than one ticket. Trace the skipped-inline path and the nested cleanup calls before changing the planner.

### What warrants a second pair of eyes

Trace the skipped-inline path and the nested cleanup calls before changing the planner.

### What should be done in the future

Record the current order and one disabled pass for each client.

### Code review instructions

Start at `packages/mid/src/opt/pipeline.ts`. Follow the example in the guide to the observable result. Check the listed contracts against the actual implementation base.

### Technical details

Baseline `6e5cf361409a02378b505edd2fff0d45f5a76f5d`. This step changes documentation and records evidence only. No compiler implementation or conformance verdict is implied.

## Step 2 — Validate the guide and send it to reMarkable

I checked the source references and ticket structure, then uploaded this guide as its own numbered PDF. The design and implementation tasks have separate completion criteria.

### Prompt Context

See Step 1 for the request. This step covers guide delivery.

### Evidence and commits

`docmgr doctor --ticket CTK-MID-002 --stale-after 30` passed. The parent ticket's `scripts/02-check-guides.py` checked paths, relations, document structures and retained observations. The source baseline is `6e5cf36`. No compiler code or commit was part of this documentation handoff.

```text
OK: uploaded 04 CTK-MID-002 Composable Mid optimization and backend preparation.pdf -> /ai/2026/12/14/CTK-ARCH-003
```

### Noteworthy decisions or failures

The cloud upload succeeded. Physical synchronization was not checked. No production implementation was tested in this step.

### Remaining requirements and next action

Record the current order and one disabled pass for each client. See [tasks](../tasks.md) for the planned implementation.
