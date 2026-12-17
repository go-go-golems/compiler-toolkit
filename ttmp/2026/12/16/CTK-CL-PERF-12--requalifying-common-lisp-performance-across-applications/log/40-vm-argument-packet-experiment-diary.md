---
Title: VM argument packet experiment diary
Ticket: CTK-CL-PERF-12
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Design, measurements and decisions for the isolated VM study
LastUpdated: 2026-12-16T22:13:14.360322003-05:00
WhatFor: "Record the bounded VM follow-up and its validation"
WhenToUse: "Before resuming the experiment or reading its measurements"
---

# VM argument packet experiment diary

## Step 1: Choose an operation and controls before examining a result

I started a new worktree at the combined candidate `e4389bd`. The earlier CPU study identified several active functions. I chose the repeated argument copy in `Machine.step` because it is localized and admits a control with the same code shape. This study covers the event report service only.

### Prompt Context

**User prompt (verbatim)**

> ok, create the tickets, for each Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> Adjust when and if needed and update the design docs accordingly.
>
> Then work on them, in parallel if appropriate, and after each big milestone,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** — Investigate one bounded VM cost during release qualification. Keep the implementation, protocol, observations and assessment in a ticket overlay. The coordinator owns publications and production decisions.

**Inferred user intent** — Reduce ordinary application cost using evidence that distinguishes useful improvements from unrelated runtime variation.

### What I did

- Created `ctk/cl-perf-12-vm` with `git worktree add -b ctk/cl-perf-12-vm /tmp/ctk-perf12-40-vm e4389bd`. Installed the locked development links with `npm ci --offline --ignore-scripts --no-audit --no-fund`. npm added 40 packages.
- Created the two records with `docmgr doc add --ticket CTK-CL-PERF-12` for `reference` and `log`. Renamed their generated numeric prefixes to `40-` within this isolated worktree.
- Read the argument and root handling in `machine.ts`, verification in `bytecode.ts`, the last-slot hint and compaction in `heap.ts`, the staged installation recipe and the PERF-07/08 service protocol. Wrote the [predeclared design](../reference/40-copying-vm-call-arguments-in-a-single-pass.md).
- The same repository instructions and Gate chapters, feature playbook and diary skill used for [PERF-09](../../CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/log/01-native-operation-design-and-implementation-diary.md) apply. Tests are remote and timed trials use uu's timing request.

### Why

The census records 5,893 ordinary call instructions and two multiple-value call instructions in 50,388 VM steps. The same change on the rare opcode provides a direct control for introducing another branch or moving code inside a large dispatch function.

### What worked

PERF-07 already stages isolated installations and runs a persistent VM after restoring a checked image. PERF-08 already records order, latency and CPU. Both are sufficient for this comparison.

### What didn't work

- During the handoff `rg -n 'calls[?:]|Map<.*string>' apps/common-lisp/src/*native* | head -30` gave `zsh:1: no matches found: apps/common-lisp/src/*native*`. Recursive `rg` with `-g "*native*"` found the files under `src/world` and confirmed the verified call map for PERF-11.
- `rg -n 'class Heap|class Machine|indexed\(' apps/common-lisp/src/{world,vm} | head -80` reported `rg: apps/common-lisp/src/vm: No such file or directory (os error 2)`. Both implementations live under `src/world`.

### What I learned

The verifier tracks packet depth. A direct read of just element zero is not justified by that check. An ordinary array traversal can preserve the supplied packet lengths, roots and mutation boundaries.

### What was tricky to build

The caller stack stays live during invocation, including in host code. Destructively popping packets earlier would remove arguments from the root walk during reentry.

### What warrants a second pair of eyes

Check the correspondence between call forms and the control policies. Compare both conditional choices and the unconditional replacement. Guard against loading the development workspace instead of the staged installation.

### What should be done in the future

Implement the release overlay, validate packet semantics and event work, then measure only the uninstrumented workers.

### Code review instructions

Start with the [design](../reference/40-copying-vm-call-arguments-in-a-single-pass.md), `Machine.step` and `roots(frame)`. Check `git diff --stat e4389bd` to confirm scope.

### Technical details

The input `apps/common-lisp/src/world/machine.ts` has SHA-256 `9f14e96f49d61776c9994594b33fa4669e286fe21c4d490cae678021e741f530`. The prior census used Node v24.18.0. Timing records must identify their actual Node version.
