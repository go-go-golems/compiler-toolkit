---
Title: Investigation diary
Ticket: CTK-ARCH-005
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Close the Gate failures and review the compiler core."
LastUpdated: 2026-12-14T18:03:51.488289641-05:00
WhatFor: "Plan and review the implementation."
WhenToUse: "During design, implementation and qualification."
---

# Investigation diary

## Step 1 — Establish the baseline and test the worked example

I inspected the merged implementation and prepared the guide for a developer new to the repository.

### Prompt Context

> ok, make a ticket for 1-2 . then do:
>
>   • Hindley–Milner language — type inference, unification, elaboration and monomorphization.
>   • Datalog — recursive query planning, semi-naive evaluation and incremental computation.
> - Pattern-matching compiler — decision trees, exhaustiveness, redundancy and alternative compilation strategies.
>
>
> (one ticket each, with Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>  for each).

### What I did

I traced `tools/gate/src/verdict.ts`, `tools/gate/records.ts`, `apps/js/test/stress/gc-helpers.ts`, `packages/toolkit/src/plan.ts` and wrote a numerical probe in `scripts/probe.mjs`.

### Why

Close the Gate failures and review the compiler core. The probe isolates one claim before implementing the larger proposal.

### What worked

The minimum shortfall is 35 per host. The isolated differences are 207 and 205. The native GC failure was a timeout. A cause for either issue remains to be established. The local Gate run passed. OK: uploaded CTK-ARCH-005 Qualification and architecture review.pdf -> /ai/2026/12/14/Compiler-Toolkit

### What didn't work

`npm run -s gate -- log r6702 --job j6757 --tail 500` showed `native: stopped by SIGTERM (the time limit)`. The request also recorded `458 passed, expected at least 493` in both JavaScript checks-on demands.

### What I learned

The minimum shortfall is 35 per host. The isolated differences are 207 and 205. The native GC failure was a timeout. A cause for either issue remains to be established.

### What was tricky to build

Distinguishing required items from reported per-mode case totals.

### What warrants a second pair of eyes

Review the implementation assumptions in the guide against the actual callers before extracting any new shared API.

### What should be done in the future

Reconstruct JS item and count evidence for both hosts from r6702 and r6620. Keep evidence with the implementation tasks.

### Code review instructions

Compare [the guide](../design-doc/01-close-the-gate-failures-and-review-the-compiler-core.md) with [the probe output](../sources/probe.txt). Follow the tasks in dependency order.

### Technical details

The guides use `a2ec1af`. Run from the repository root in a worktree without other local Gate links.

```sh
npm run -s gate -- link ttmp/2026/12/14/CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/gate
npm run -s gate -- test --here --base a2ec1af --suites task/design-studies
npm run -s gate -- unlink
```
