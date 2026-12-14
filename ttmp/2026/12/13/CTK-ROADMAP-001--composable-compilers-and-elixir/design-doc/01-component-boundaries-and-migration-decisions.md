---
Title: Component boundaries and migration decisions
Ticket: CTK-ROADMAP-001
Status: active
Topics:
    - tooling
    - js
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/whole/link.ts
      Note: Whole-program entry and linking after the split
    - Path: repo://packages/mid/src/opt/gcroots.ts
      Note: Root placement and repair
    - Path: repo://packages/toolkit/docs/design.md
      Note: Original tradeoffs
    - Path: repo://packages/toolkit/src/stages.ts
      Note: Existing graph evaluation and invalidation
    - Path: repo://packages/workbench/src/adapter.ts
      Note: Current worker contract
ExternalSources: []
Summary: "Separate language decisions from reusable compiler mechanisms and verify the boundaries with JS, Typed and Elixir."
LastUpdated: 2026-12-13T10:29:27.027110818-05:00
WhatFor: "Separate language decisions from reusable compiler mechanisms and verify the boundaries with JS, Typed and Elixir."
WhenToUse: "Start with the roadmap, then begin the experiments, both JS extractions and the JS workbench prototype."
---

# Component boundaries and migration decisions

[Roadmap](../ROADMAP.md) · [Ticket](../index.md) · [Implementation tasks](../tasks.md)

## A change that should be easy

Suppose a JS developer wants to find out why a property read was repeated. They should be able to select the bytecode site, inspect the typed graph, see the effect assumption, vary load elimination and compare results. An Elixir developer inspecting an unnecessary tuple allocation should get the same navigation, even though there are no JS maps, inline caches or bailout states involved.

These are the supported design clients. Existing compilers retain their current input domains. The new language target is the sequential fragment defined by CTK-ELIXIR-001 and its explicit extension in CTK-ELIXIR-002. CLI compilation, browser inspection and scheduled measurement are different hosts of these components.

## Ownership rules

| Owner | Owns | Keeps out |
|---|---|---|
| Toolkit | Definitions, builders, graph algorithms, stages, instrumentation and provenance | Host I/O, language-specific types and UI widgets |
| Frontend | Grammar, source positions, effects, exemptions, specialization and refusal reasons | Backend selection mechanics |
| Runtime | Value encoding, layout, roots to mark, allocation and scanning | General IR mutation and optimizer scheduling |
| Mid | Executable shared operations, type facts, module consistency, root placement and optimization | JS object or Elixir pattern semantics |
| Backend and execution | Target translation, linking, host resources and execution | Source parsing |
| Workbench | Project edits, display, worker messages and user interactions | Compiler policy duplicated in the page |

A new folder within an app is the default. A shared toolkit operation needs a semantics independent of the application. A new package additionally needs a dependency boundary that subpath exports cannot provide cheaply. An operation with extra language semantics can live in a frontend IR or an additive private Mid definition whose owner lowers it away before standard consumers. Changing the exported singleton with `.op` would affect all its clients.

## Three lifetimes

**Definition.** Assemble an IR, ordered pipeline or stage graph once. Composition can grow the definition while building it. Deriving an alternative pipeline must not edit the baseline. Retain today's short op spec and derive docs and signatures from the same spec. The cost of a universal plugin registry would be a second representation to validate.

**Compilation.** Inputs include source, fixed configuration and any profile. A session owns its stage values, statistics and invalidation. A pass may mutate its private module. If a consumer can mutate an artifact still available to another consumer, arrange ownership transfer or copy at that boundary. Cloning every stage hides ownership mistakes at real cost. Compare memory on Acorn and SSR before committing to a retention policy.

**Execution.** An instance owns roots, globals, external effects and output. Shared artifact caching must not retain one run's mutable heap for the next. A dynamic documentation callback executes on inspection with a selected artifact. An op evaluator executes for the running program. A builder callback runs while constructing code. Keeping these phases distinct preserves the simplicity of plain JS functions.

## One end-to-end change

1. JS records the location on Ign and connects the translated TJS operations through origins. A profile identifies the function and bytecode offset. Shared analysis machinery handles graph traversal while JS determines which resume edges count.
2. The workbench requests a trace for that function. The worker resolves contextual documentation against that revision. It sends text, IDs and relationships to the page. Source edits invalidate the old selection.
3. Changing a pipeline parameter recomputes the affected stage and its consumers. A fresh session with those settings must give equivalent behavior. Hold the original output long enough to compare the paths in the UI.
4. The frontend lowers and finalizes a program. Moving heaps require precise roots before general optimization. Conservative scanning has its own late placement. The runner consumes the resulting artifact. Verify getter counts, handler selection and output before discussing performance.
5. Repeat the same inspection using Typed's own path to RV32. If a frontend must invent a profile, a TJS graph or a Wasm module to use the UI, the boundary is still wrong.

## Cutover plan

Move complete responsibilities, including all direct imports in tests, tooling and benchmarks. The JS frontend owner coordinates `Program` and source identity. The optimizer owner coordinates `Ign → TJS` and linking. The API owner merges the final public entry points when both paths are known. Avoid simultaneous independent edits to `index.ts`. A temporary failing branch is acceptable. Delete superseded exports, flags and code before integration. No shims. Preserve user project contents and the established meaning of traces through deliberate caller updates.

## Later

- Extend a second runtime only after its representation has been exercised by an actual program.
- Revisit a general asynchronous executor when the worker and synchronous DAG show a concrete scheduling deficiency.

## Review handoff

Check that each shared service has an actual caller on both sides of its proposed boundary. Follow the [validation and landing rules](../ROADMAP.md#validation-and-landing) for the affected paths. Record the selected alternative, evidence and next action in the [diary](../log/01-roadmap-diary.md).
