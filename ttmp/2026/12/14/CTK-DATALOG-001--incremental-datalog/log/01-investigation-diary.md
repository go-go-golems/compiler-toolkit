---
Title: Investigation diary
Ticket: CTK-DATALOG-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Compile recursive rules and maintain their results."
LastUpdated: 2026-12-14T18:04:05.665182349-05:00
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

I traced `apps/query/src/planner.ts`, `apps/query/src/dpccp.ts`, `apps/minikanren/src/tables.ts`, `packages/toolkit/src/std/graph.ts` and wrote a numerical probe in `scripts/probe.mjs`.

### Why

Compile recursive rules and maintain their results. The probe isolates one claim before implementing the larger proposal.

### What worked

The chain model needed six indexed probes instead of fourteen. Deletions require attention to cyclic self-support. The local Gate run passed. OK: uploaded CTK-DATALOG-001 Incremental Datalog.pdf -> /ai/2026/12/14/Compiler-Toolkit

### What didn't work

No probe or upload failed. The calculation does not establish performance on a workload.

### What I learned

The chain model needed six indexed probes instead of fourteen. Deletions require attention to cyclic self-support.

### What was tricky to build

Handling insertions into external relations after the recursive frontier is empty.

### What warrants a second pair of eyes

Review the implementation assumptions in the guide against the actual callers before extracting any new shared API.

### What should be done in the future

Parse, check and stratify positive recursion by component. Keep evidence with the implementation tasks.

### Code review instructions

Compare [the guide](../design-doc/01-compile-recursive-rules-and-maintain-their-results.md) with [the probe output](../sources/probe.txt). Follow the tasks in dependency order.

### Technical details

The guides use `a2ec1af`. Run from the repository root in a worktree without other local Gate links.

```sh
npm run -s gate -- link ttmp/2026/12/14/CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/gate
npm run -s gate -- test --here --base a2ec1af --suites task/design-studies
npm run -s gate -- unlink
```
