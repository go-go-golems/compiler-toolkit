---
Title: Investigation diary
Ticket: CTK-MATCH-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Check coverage and compile ordered pattern matrices."
LastUpdated: 2026-12-14T18:04:11.943901997-05:00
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

I traced `apps/elixir/src/compiler.ts`, `apps/minikanren/src/ground.ts`, `packages/toolkit/src/stages.ts`, `packages/toolkit/src/docs.ts` and wrote a numerical probe in `scripts/probe.mjs`.

### Why

Check coverage and compile ordered pattern matrices. The probe isolates one claim before implementing the larger proposal.

### What worked

Testing y before x used six comparisons instead of eight. All four results agree. This comparison excludes guard costs. The local Gate run passed. OK: uploaded CTK-MATCH-001 Pattern matching compiler.pdf -> /ai/2026/12/14/Compiler-Toolkit

### What didn't work

No probe or upload failed. The calculation does not establish performance on a workload.

### What I learned

Testing y before x used six comparisons instead of eight. All four results agree. This comparison excludes guard costs.

### What was tricky to build

Preserving first-match priority when expanding guarded alternatives.

### What warrants a second pair of eyes

Review the implementation assumptions in the guide against the actual callers before extracting any new shared API.

### What should be done in the future

Resolve constructors, binders and typed patterns. Keep evidence with the implementation tasks.

### Code review instructions

Compare [the guide](../design-doc/01-check-coverage-and-compile-ordered-pattern-matrices.md) with [the probe output](../sources/probe.txt). Follow the tasks in dependency order.

### Technical details

The guides use `a2ec1af`. Run from the repository root in a worktree without other local Gate links.

```sh
npm run -s gate -- link ttmp/2026/12/14/CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/gate
npm run -s gate -- test --here --base a2ec1af --suites task/design-studies
npm run -s gate -- unlink
```
