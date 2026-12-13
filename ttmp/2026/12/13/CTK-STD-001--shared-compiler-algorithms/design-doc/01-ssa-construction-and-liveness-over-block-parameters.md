---
Title: SSA construction and liveness over block parameters
Ticket: CTK-STD-001
Status: active
Topics:
    - tooling
    - js
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/translate.ts
      Note: Register SSA policy
    - Path: repo://packages/mid/src/opt/gcroots.ts
      Note: Live across calls
    - Path: repo://packages/mid/src/ssa.ts
      Note: Sealed block algorithm
    - Path: repo://packages/toolkit/src/ir.ts
      Note: Ownership and mutation
    - Path: repo://packages/toolkit/src/std/dataflow.ts
      Note: Reachable worklist
ExternalSources: []
Summary: "Share sealed-block SSA construction and live-value analysis while keeping language policy at call sites."
LastUpdated: 2026-12-13T10:32:15.213521736-05:00
WhatFor: "Share sealed-block SSA construction and live-value analysis while keeping language policy at call sites."
WhenToUse: "Compare RegSsa in translate.ts with SsaBuilder in Mid and compare the three live-value consumers before moving code."
---

# SSA construction and liveness over block parameters

[Roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md) · [Ticket](../index.md) · [Implementation tasks](../tasks.md)

## Supported IR and existing machinery

Target toolkit functions using `tk.frag.edges` with block parameters and explicit edge arguments. Construction works on open blocks whose incoming edges the builder records. Analysis consumes finished graphs. The Mid updater repairs existing SSA after code motion. Ign has untyped registers and supplies undefined at entry. Mid tracks machine types and makes typed zero values. Elixir's pattern bindings need lexical validation and do not inherit either default.

## Move the algorithm, keep policy small

Extract the bookkeeping from `packages/mid/src/ssa.ts`. Keep variable definitions, incoming edge indices, incomplete parameters, forwarding, resolving and sealing together. Let the caller describe a variable, make one parameter and materialize the initial value. Keep type tables, `typedParams`, vector constants and names in Mid. Ign can discard the `RegSsa` subclass and its direct mutation of `varParams`. Callers can already create blocks and adopt them.

```js
// Proposed shared shape. The implementation owns insertion and restoration
// of the entry cursor when requesting an initial value.
const ssa = tk.std.ssaBuilder(b, {
  parameter: (b, block) => b.params(block, 1)[0],
  initial: b => b.oddball('undefined'),
})
```

Preserve the updater use in GC repair. A loop header read before its back edge creates an incomplete parameter. Sealing appends each incoming argument. If all non-self arguments agree, remove the parameter and the corresponding argument on every edge, update uses and revisit affected parameter users. A predecessor block can have more than one edge to the same destination. Keep the edge index, even when predecessor identities coincide.

## One backwards analysis

Use the toolkit's existing graph, set lattice and worklist where their reachability semantics match. For an edge-argument IR, scan the terminator's outgoing argument uses once. Block parameters are definitions at the beginning of their block. Propagate only nonlocal live-ins across predecessors.

```text
out[B] = union of successor live-ins
scan backwards from out[B]
  across(v) = live after v with v's own result removed
  before(v) = across(v) union relevant uses of v
in[B] = before first operation minus parameters of B
```

Provide live-in, before-operation and selected live-across queries. Avoid a full set for every instruction in a large function. Retain a block solution and scan requested points, or collect requested call sites in one sweep. Ign rematerializes constants and models fused typeof comparisons. Mid GC needs call-site liveness including derived addresses for diagnostics. **Compute liveness before classifying roots.** Filtering solely by `GC_ROOT` at the start would hide derived values. Mid specialization needs stable ordering when building arguments.

The existing solver walks from entry. Compare all-block needs in `opt/gcroots.ts` and `spec/specialize.ts` with the sibling workbench's `src/stdlib/flow/liveness.ts`. Add an explicit all-block traversal to the solver if required. Ign's reachable-only behavior stays distinct. Leave machine and mutable-local analyses alone unless the facts agree.

## Migration and checks

Run diamond, self-loop, repeated edge, unreachable cycle, trivial-parameter cascade and call-result fixtures. For a moving collector, follow the reload through a join where only one path collected. Use `packages/mid/test/ssa.test.ts` and `gcroots-precise.test.ts`, Ign guards and specialization cases. Check the public TypeScript inference and toolkit host constraints. Measure worklist visits and allocation cost on real JS and C graphs.

Split `packages/toolkit/src/ir.ts` at definition, mutation and construction boundaries touched by this move. Keep revision changes and use-list maintenance together. Preserve class identity and provenance. Evaluate reusable cloning and lowering against 01 before expanding `tk.lower` beyond its existing phi and CFG cases.

## Later

- A general framework for copying arbitrary exceptional control flow awaits another consumer with matching semantics.

## Review handoff

Check block argument mapping, loop repair and unreachable blocks before removing the old implementations. Follow the [validation and landing rules](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md#validation-and-landing) for the affected paths. Record the selected alternative, evidence and next action in the [diary](../log/01-design-diary.md).
