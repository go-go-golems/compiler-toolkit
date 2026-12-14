---
Title: Splitting whole compilation around TJS contracts
Ticket: CTK-JS-RESTRUCTURE-002
Status: active
Topics:
    - js
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/ic/context.ts
      Note: Miss paths
    - Path: repo://apps/js/src/iteration.ts
      Note: Resume arguments
    - Path: repo://apps/js/src/lower.ts
      Note: Restart policy
    - Path: repo://apps/js/src/maps.ts
      Note: Effect checks
    - Path: repo://apps/js/src/stages.ts
      Note: Trace consumer
    - Path: repo://apps/js/src/whole/plan.ts
      Note: Versioning and lowering
ExternalSources: []
Summary: "Replace whole.ts with explicit JS planning, specialization, lowering and linking phases."
LastUpdated: 2026-12-13T10:32:12.092169118-05:00
WhatFor: "Replace whole.ts with explicit JS planning, specialization, lowering and linking phases."
WhenToUse: "Trace a profiled named load from Ign to its miss path and compare it with an effect-free compiled function."
---

# Splitting whole compilation around TJS contracts

[Roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md) · [Ticket](../index.md) · [Implementation tasks](../tasks.md)

## Contract and baseline

Work on the accepted Ign modules, function tiers and whole-program configurations already supported by `apps/js`. Include unprofiled, profiled and widened loop versions, forced bailouts, handlers and the optional SSR selections. Keep the distinction between an eligible pure function that can restart in the host and a standalone program that has already performed visible effects. Forcing both through the same exit would replay user code.

`whole.ts` currently owns `speculateWhole` (line 135), access planning, liveness (445), `wholeFunction` (543), `compileWhole` (1345) and `lowerWholeBody` (1628). Use those entry points to map current behavior before moving state. Keep a single small composition entry. Each phase returns the data the next phase reads and leaves optional reporting to instruments.

## Proposed phases

1. **Plan.** Separate profile data, validation, merging and matching from the recorder that uses Node's proxy detection. Keep adversarial profiles in testing tools. Preserve the untyped discovery pass that finds refused functions before numeric inference. Carry refusal location and reason together. Compute proven types, profile assumptions and widened loop versions separately.
2. **Build TJS.** Per version, own a value map, representation conversions and block parameters. A JS resume builder owns live arguments, generic continuations and resume positions. Distinguish before-op and after-op states. A call returning a result must make it available to the continuation. Preserve the current exclusions for handlers, arguments and loop entry.
3. **Optimize.** Retain hot-call inlining, virtualization, access splitting, load elimination and retyping in that order under their current conditions. Replace custom extended traversal in `inline.ts` with a JS graph view over ordinary successors plus bailout destinations. Supply `statesFor(block)` and argument mapping for `virtual.ts`, `iteration.ts` and `retype.ts`. Preserve an ordinary-edge view for reasoning about speculative dominance. A synthetic block edge alone cannot establish dominance at an interior exit.
4. **Lower.** Separate number operations, conversions, calls, exceptions, guards and properties. Use typed handler functions first. Each receives an insertion point and the few capabilities it uses. Keep the shared numeric cases in one place with `lower.ts`. Split `ics.ts` by named, indexed, global, construction and field operations. Explicitly pass the slow continuation, including whether it returns.
5. **Link.** Declare runtime functions, direct and uniform entry signatures, image objects, feedback storage and tables before finalizing memory. Replace registration by side-effect imports with explicit builtin and table contributions. Finish the program, clean unreachable blocks, prune, preserve precise roots, retain no-inline policy and remove dead functions. The resulting program is consumed by 07. Keep diagnostics, profile reports and selected traces separately accessible.

## Constrain experiments by real effects

Consider the CTK-049 fixture. A getter mutates an alias between two reads. If a miss terminates optimized execution, the continuation sees the mutated field. If a late transformation instead calls a helper that returns, an earlier elimination of the second load may now be wrong. Carry the existing `keyedBailout` and returning-call checks through selection and emission. Do not equate a frequent profile outcome with a proof.

Place string guards, props, iteration and construction at their TJS positions. Preserve dispatch emission during lowering, scan selection before pruning and output replacement after pruning. The latter changes retained table entries and needs the original helper body. Keep root insertion after these transformations. A single append-only pass list would lose these distinctions.

## Acceptance

Exercise an aliasing getter, throwing getter inside `try/finally`, inlined call with a resumed result, virtual object materialization, loop version change and a live reference moved by GC. Use existing guarded, wrong-profile, stress and stage tests. Check trace-repl function keys and origin sites in `stages.ts`. Compare Acorn and React SSR checksums, compile time, memory and generated size. Delete the old whole-program implementation and update CLI, tests and benchmark imports together.

## Later

- New speculation policies and broader eligibility for protected transformations need independent performance and semantic evidence.

## Review handoff

Require evidence that failed guards preserve prior effects and that late rewrites preserve heap facts. Follow the [validation and landing rules](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md#validation-and-landing) for the affected paths. Record the selected alternative, evidence and next action in the [diary](../log/01-design-diary.md).
