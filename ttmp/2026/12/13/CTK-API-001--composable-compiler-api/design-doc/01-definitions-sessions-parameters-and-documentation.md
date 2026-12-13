---
Title: Definitions sessions parameters and documentation
Ticket: CTK-API-001
Status: active
Topics:
    - tooling
    - js
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/inline.ts
      Note: Policy options
    - Path: repo://apps/typed/src/compiler.ts
      Note: Independent client
    - Path: repo://packages/toolkit/src/ir.ts
      Note: Definitions and fragments
    - Path: repo://packages/toolkit/src/pass.ts
      Note: Pass combinators
    - Path: repo://packages/toolkit/src/stages.ts
      Note: Existing cache
ExternalSources: []
Summary: "Make definitions inspectable, keep compilation state local and let one parameter declaration drive a compiler and its UI."
LastUpdated: 2026-12-13T10:32:17.844175928-05:00
WhatFor: "Make definitions inspectable, keep compilation state local and let one parameter declaration drive a compiler and its UI."
WhenToUse: "Use the current Typed pipeline and the JS inliner as independent examples. Check item 01 before finalizing method names."
---

# Definitions sessions parameters and documentation

[Roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md) · [Ticket](../index.md) · [Implementation tasks](../tasks.md)

## Scope and vocabulary

Support trusted JS definitions, synchronous toolkit stages, ordinary callbacks, existing IR fragments, named passes and application-specific inputs. Use JS's whole-program path and Typed's independent RV32 path as acceptance clients. Extend existing `IR`, `Pass`, `StageGraph` and instruments. Adding a second evaluator or DSL parser would give the same stages two execution models.

A definition describes a component. A new compilation session binds graph inputs and caches outputs. A runtime instance executes a compiled artifact. Dynamic documentation reads a selected revision during inspection. No runtime program should need a documentation renderer.

## Proposed public examples

```js
const maxCallee = tk.param('maxCallee')
  .integer().min(0).default(MAX_CALLEE)
  .doc({ summary: 'Largest eligible callee in bytecode bytes.' })

const inline = tk.pass('inline')
  .params({ maxCallee })
  .module((module, params) => inlineHotCalls(module, params))
  .doc(({ params }) => ({
    summary: 'Inline hot direct calls.',
    detail: params ? `Budget of ${params.maxCallee} bytecode bytes` : undefined,
  }))

const baseline = tk.pipeline('profiled').use(inline, virtualize, split, loads, retype)
const alternate = baseline.derive('no-inline').remove('inline')
```

These are proposed calls. Today `.module` receives the module and `.about` stores a string. Replace the latter with `.doc` at public call sites and port the existing descriptions. Keep number defaults from the owning optimization. A byte count has a natural lower bound of zero. A visual slider's range can come from the current program rather than imposing an arbitrary compiler limit.

Support static objects and callbacks on IRs, named operations, fragments, analyses, passes, rules, parameters, pipelines and stages through the same document representation. Keep `ir.op(name, spec)` as the short form. Attach per-op documentation to the definition via `ir.opNamed(name).doc(...)` so a chain returning an IR cannot accidentally annotate the preceding op. Reuse names, argument counts and attribute declarations for signatures. A separate fluent op constructor is optional if literals already describe the grammar.

### Inspection at the worker boundary

A request identifies the component, stage, revision and optionally function and value. Resolve the callback where the live IR exists. Return plain text, examples, links and highlight IDs. Completion consumes names and signatures without invoking the compiler or executing user input. Use the existing strict diagnostic machinery for unknown members. A misspelled stage gets its suggestion from the graph's actual node names. Show a useful summary even before the first compile.

### Composition and ownership

Implement ordered pipeline derivation over `tk.seq`, `tk.when` and named passes. Preserve ordering by declaring the stage at which each pipeline runs. An SSR table rewrite after pruning does not belong among TJS value rewrites. Keep stats per session. Make edits to a derived pipeline independent of baseline. Existing pass instrumentation still handles skip, trace and verification.

Start sessions by instantiating the same declared graph factory separately. Use `set` and `runs` from the present graph. Place source, training profile, optimization settings and target selection on distinct dependencies. A profile change invalidates specialization. An inlining budget change invalidates optimization and its consumers. A second target reuses finalized inputs with private mutable copies. If the one-shot graph retains too much memory, release an artifact after its last scheduled consumer and recompute on a later request. Measure before adding retention options.

## Acceptance and migration

Run a baseline, a derived variant and baseline again, interleaving independent sessions. Compare against fresh builds, inspect `runs` deltas and check no cross-session graph edits. Verify help and completions for the actual `untag_int32` signature with and without a selected value. Port Typed's named pass list and JS profile options. Cover type inference and invalid compositions in `test/types.test.ts`, examples in the guide and the release note for the breaking API. Keep renderer and DOM types outside the toolkit.

## Later

- Distributed scheduling and persisted cross-process caches require evidence beyond interactive stage reuse.

## Review handoff

Review stage invalidation, mutable artifact ownership, public type inference and behavior when no UI is present. Follow the [validation and landing rules](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md#validation-and-landing) for the affected paths. Record the selected alternative, evidence and next action in the [diary](../log/01-design-diary.md).
