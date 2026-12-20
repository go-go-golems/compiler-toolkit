---
Title: Implementation diary
Ticket: CTK-OS-008
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Replace an admission policy on a live endpoint and show which version made each decision."
LastUpdated: 2026-12-19T22:09:00.755838392-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1: Identify the executable question

I started CTK-OS-008 from Glass revision `48f4aa6` on an isolated worktree. Replace an admission policy on a live endpoint and show which version made each decision. The guide precedes code so another contributor can reconstruct the experiment.

### Prompt Context

**User prompt (verbatim)**

> /goal Ok, create all of them, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
>
> GThen implement them, cocommit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> When a ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Replace an admission policy on a live endpoint and show which version made each decision.

**Inferred user intent** Make the research claim reproducible and teach its implementation to a new contributor.

### What I did

Read `os/pulse/workstation/policy.worker.ts` and the corresponding section of the working copy of os/IDEAS.md. Created the guide, diary and three tasks through docmgr.

### Why

Use the existing toolkit and focus the experiment on one observable distinction. The workstation worker selects a simulated task. We need a decision at the actual service endpoint.

### What worked

A Mid function using i32.le_u returned 1 for (2, 3) after wasmBinary and instantiateWeb.

### What didn't work

No failures in this investigation.

### What I learned

The workstation worker selects a simulated task. We need a decision at the actual service endpoint.

### What was tricky to build

The scope must make this observable. Review the validator and publication order.

### What warrants a second pair of eyes

Review the validator and publication order.

### What should be done in the future

Write the design, deliver it and implement the trace in the ticket.

### Code review instructions

Begin with [the guide](../design-doc/01-garden-intern-guide.md) and compare its source references with the linked workspace.

### Technical details

Initial workspace command `npm install --offline --ignore-scripts --no-audit --no-fund` linked 119 packages. The user prefers scoped research experiments over unrelated checkpoints.

Guide revision `6418619`. `remarquee upload bundle ttmp/2026/12/19/CTK-OS-008--garden-installing-compiled-policies-in-a-running-service/design-doc/01-garden-intern-guide.md --name "CTK-OS-008 Garden Intern Guide" --remote-dir /ai/2026/12/19/CTK-OS-008 --toc-depth 2 --non-interactive` returned `OK: uploaded CTK-OS-008 Garden Intern Guide.pdf -> /ai/2026/12/19/CTK-OS-008`. This confirms cloud delivery.

## Step 2: Implement and observe Garden

The live quota service now accepts a bounded expression as source and executes a closed WebAssembly function at each dispatch.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Replace an admission policy on a live endpoint and show which version made each decision.

**Inferred user intent** Make the research claim reproducible and teach its implementation to a new contributor.

### What I did

Added a typed postfix stack, Mid lowering, capability-scoped installation and a snapshot of recorded decisions.

### Why

A fixed threshold would demonstrate configuration. Compiling two independent comparisons and combining them exercises program verification and execution.

### What worked

`npm run -s demo -w os/garden` changed only the equality decision for costs 4, 5 and 6 with five units left. `node --conditions=ctk-source test/policy.test.ts` in os/garden passed all three tests.

### What didn't work

No implementation failures in this step.

### What I learned

An unconstrained yes from the program is insufficient to authorize a six-unit debit. The independent service check denied it.

### What was tricky to build

Use distinct types for words and truth values even though both lower to i32. Publish only after the function is instantiated.

### What warrants a second pair of eyes

Inspect upper-bound comparisons, unsupported operations, budget checks and failed publication.

### What should be done in the future

Examine longer policies before applying this approach to latency-sensitive scheduling.

### Code review instructions

Start with compilePolicy, follow operation through the actual broker and compare inspect().history.

### Technical details

Three sample modules measured 62 bytes each. The broker's policy.work and policy.wire limits are reused.
