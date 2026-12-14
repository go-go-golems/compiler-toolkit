---
Title: Implementation diary
Ticket: CTK-HM-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Implementation and qualification of the let-polymorphic functional compiler."
LastUpdated: 2026-12-14T18:28:55.7015519-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1 — Give expressions stable lexical identities

I reviewed the expected execution and inference contracts at `037f749`. I started with the private workspace and the boundary between syntax and resolved programs. The repository uses Node v24.18.0 locally. The TypeScript settings and both-mode scripts follow the existing automata workspace.

### Prompt Context

**User prompt (verbatim):** "Ok, do it, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"

**Assistant interpretation:** Implement CTK-HM-001 on the shared branch. Record choices, milestones and actual Gate evidence.

**Inferred user intent:** Stress the toolkit with genuine inference, specialization and higher-order execution.

### What I did

- Read the design, the toolkit's source and stage documentation, the API design checklist, Gate workflow and feature playbook.
- Compared `apps/typed/src/frontend/parser.ts` with the functional grammar, and inspected `apps/minikanren/src/unify.ts`. Its persistent terms support search branches. HM needs type quantification and a solver per analysis.
- Created the manifest, tsconfig and diary. Coordinated root package registration with the integrating agent.

### Why

An identifier may shadow another with the same spelling. A distinct binder ID lets the solver and closure conversion agree without keying either pass on source names.

### What worked

The template inspection showed the expected `ctk-source` condition, erasable TypeScript and workspace scripts. The node version probe succeeded.

### What didn't work

No validation was requested at the setup milestone. The program is incomplete.

### What I learned

The inferred type and the requested concrete entry belong in different graph branches. Changing the latter should preserve the solver output.

### What was tricky to build

Recursive binders must be visible in their initializer. Non-recursive binders must see the previous scope there. The resolver records binder IDs separately from immutable syntax.

### What warrants a second pair of eyes

Check that binding sites include both the function parameter and a recursive definition, even when shadowing uses the same spelling.

### What should be done in the future

Exercise syntax and binding edge cases, inference and elaboration together once the compiler is registered.

### Code review instructions

Read `src/parse.ts` then `src/resolve.ts`. Follow a repeated identifier from its token range to its binding.

### Technical details

Use zero-based, end-exclusive UTF-16 offsets in diagnostics. The runtime accepts trusted compiler outputs. The CLI reads HM source as text.
