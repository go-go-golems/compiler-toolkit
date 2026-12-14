---
Title: Implementation diary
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
Summary: "Typed pattern matrices, usefulness and executable decisions."
LastUpdated: 2026-12-14T18:29:20.092738086-05:00
WhatFor: "Track implementation milestones and qualification."
WhenToUse: "When reviewing pattern semantics or comparing strategies."
---

# Implementation diary

## Step 1 — Check patterns and compute witnesses

I created the private match workspace, a typed builder and one matrix specialization operation. The checker and witness search are ready to drive from a stage graph. The first commit covers static analysis. Runtime support and tests follow.

### Prompt Context

**User prompt (verbatim)**

> Ok, do it, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

**Assistant interpretation** Implement CTK-MATCH-001 from the approved design in parallel with the other compiler studies.

**Inferred user intent** Exercise the toolkit with a real language compiler whose primary artifact is an inspectable decision graph.

### What I did

- Read the ticket guide and the toolkit's API design checklist. Inspected `apps/elixir/src/compiler.ts` where list tests precede field access.
- Reused the private automata workspace layout, strict TypeScript options and both checks modes. The coordinator owns the workspace registration, lockfile and Gate configuration.
- Implemented finite inhabitants of mutually recursive declarations, typed constructors, alternatives with identical binder environments and duplicate binder diagnostics.
- Implemented `witness` for typed inputs and complete sets of heads, with the default matrix handling missing constructors and integer gaps.

### Why

The Elixir emitter lowers tests directly into language-specific blocks. The matrix preserves source order and permits independent decisions about coverage and selection. The toolkit already provides definition help and stage ownership.

### What worked

The manifest was accepted by the coordinator for workspace linking. No runtime qualification yet.

### What didn't work

No implementation failures observed at this checkpoint. Validation is intentionally deferred until both consumers use the matrix.

### What I learned

A closed constructor family can contain impossible cases. Building finite examples bottom up avoids spuriously reporting those as missing.

### What was tricky to build

Nested alternative diagnostics must retain the entire subject vector. The context passed to `inspect` rebuilds each candidate inside its surrounding pattern. Earlier arms of a guarded clause mask its later arms even though the clause cannot establish unconditional coverage.

### What warrants a second pair of eyes

Check wildcard handling in recursive types, narrowing of the integer default branch and guard behavior on partially overlapping arms.

### What should be done in the future

Connect the decision compiler, compare strategies on finite domains and inspect selected binding paths.

### Code review instructions

Read `src/types.ts`, `cases.ts`, `matrix.ts` and then `useful.ts` under `apps/match`. Follow `specialize` with and without a head.

### Technical details

The initial base is `037f749`. Pattern constructors return frozen nodes. Inputs are typed by the expected declaration at each occurrence. The only primitives are Boolean and signed i32.
