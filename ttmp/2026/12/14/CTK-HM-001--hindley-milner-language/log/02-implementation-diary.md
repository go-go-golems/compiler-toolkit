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

## Step 2 — Solve constraints and elaborate the typed tree

After the parser and resolver commit `8721a42` I implemented rank-one inference, explicit evidence and a solver-independent Core check. The assembled inference path passed nine cases in each mode and type checking on the local Gate host.

### Prompt Context

See Step 1. The question here is which types may vary across references to the same binding.

### What I did

- Added immutable type constructors, a solver with normalized substitution links, an occurs check and deterministic scheme rendering in `types.ts`.
- Added `infer.ts`, which maintains scope during inference, resolves type equations and saves instantiation arguments. Its recursive placeholder is visible while inferring one definition.
- Added `core.ts` to express quantifier and witness tables over the resolved tree. The verifier checks the type equations without consulting the solver.
- Added parser, scope, inference and corrupted-evidence regressions in `test/inference.test.ts`.

### Why

A substitution chain can make a nominally fresh result depend on the outer environment. Excluding normalized free environment variables prevents accidental generalization. Recursive references inside a definition have its own monotype. Outside the initializer they can instantiate independently.

### What worked

`npm run -s gate -- test --here --base 037f749 --suites test/apps/hm,typecheck/apps/hm` at working tree `ad5a1d78eb63a6e6` passed checks-off 9, checks-on 9 and typecheck. See `sources/inference.log`.

### What didn't work

No failures. This run did not cover arm64 or execution.

### What I learned

The verifier can reject the deliberate replacement of a Boolean witness with Int even when all syntax nodes are unchanged.

### What was tricky to build

Recursion elaborates a use before the definition's quantifiers exist. Track the use while the binder is recursive, then reintroduce the final type parameters in its own body.

### What warrants a second pair of eyes

Confirm that inner let generalization excludes all captured types after constraint propagation. Inference can build large types by repeated pairing.

### What should be done in the future

Specialize by demand and lower captures to runtime environments.

### Code review instructions

Follow the nested use of `f` in the captured-variable test. Compare `infer` with `verify` on the deliberate witness corruption.

### Technical details

`schemes.result` and `schemes.bindings` distinguish the whole typed result and individual binder schemes. `work.visits` counts solver normalization calls, not wall time.
