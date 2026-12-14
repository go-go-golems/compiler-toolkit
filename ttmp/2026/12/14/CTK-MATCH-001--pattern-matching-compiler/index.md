---
Title: Pattern matching compiler
Ticket: CTK-MATCH-001
Status: complete
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/elixir/src/compiler.ts
      Note: Implementation boundary discussed in the guide
    - Path: repo://apps/match/src/decision.ts
      Note: Compile ordered switches and guard continuations
    - Path: repo://apps/match/src/index.ts
      Note: Stage graph and public API
    - Path: repo://apps/match/src/matrix.ts
      Note: Shared specialization
    - Path: repo://apps/match/src/useful.ts
      Note: Concrete witnesses and diagnostics
    - Path: repo://apps/match/test/recursive.test.ts
      Note: Direct matching oracle and bounded lists
    - Path: repo://apps/minikanren/src/ground.ts
      Note: Implementation boundary discussed in the guide
    - Path: repo://packages/toolkit/src/docs.ts
      Note: Implementation boundary discussed in the guide
    - Path: repo://packages/toolkit/src/stages.ts
      Note: Implementation boundary discussed in the guide
ExternalSources: []
Summary: Check coverage and compile ordered pattern matrices.
LastUpdated: 2026-12-14T18:52:42.181165889-05:00
WhatFor: Plan and review the implementation.
WhenToUse: During design, implementation and qualification.
---

# Pattern matching compiler

[Read the implementation guide](design-doc/01-check-coverage-and-compile-ordered-pattern-matrices.md) · [Tasks](tasks.md) · [Diary](log/01-investigation-diary.md) · [Changelog](changelog.md)

## Baseline

The guide targets merged main `a2ec1af`. The implementation landed in `04deb77` and `99d999d`. Local validation passed. [r6809](../CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/sources/clients.log) passed 15 cases per mode on both native hosts. The [HM allocator](../../../../../apps/hm/examples/allocate.ts) uses a checked, exhaustive decision program for opcode dispatch. Testing y before x used six comparisons instead of eight. All four results agree. This comparison excludes guard costs.

## Implementation

Start with [the workspace example](../../../../../apps/match/README.md), [implementation diary](log/02-implementation-diary.md) and [x64 Gate verdict](sources/gate-verified.txt). The comparison includes the complete three-clause Boolean cube domain and bounded recursive lists.

### Compilation experiment

[measure.mjs](scripts/measure.mjs) measures decision compilation for 729 prechecked matrices per sample in flat and nested workloads. It runs a warmup for each policy and alternates their order. Result comparisons and work accounting happen outside the timed section. The script reports compiled graph sizes, projections, guard calls and structural tests. The [reserved-host measurements](sources/ctk-match-compile.jsonl) show 496 fewer switch tests on the flat workload and 244 fewer on the nested one. The build time samples were noisy for both strategies.

Run the following from the repository root when no other ticket configuration is linked.

```sh
ticket=ttmp/2026/12/14/CTK-MATCH-001--pattern-matching-compiler
npm run gate -- link "$ticket/gate"
OUT="$ticket/sources" tools/bench/uu.sh ctk-match-compile
npm run gate -- unlink
```

## Evidence

[Calculation](scripts/probe.mjs) · [Observed output](sources/probe.txt) · [Shared Gate setup](../CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/gate/85-studies.ts)

OK: uploaded CTK-MATCH-001 Pattern matching compiler.pdf -> /ai/2026/12/14/Compiler-Toolkit

## Related work

- [CTK-ARCH-005 — Qualification and post-refactoring architecture review](../CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/index.md)
- [CTK-HM-001 — Hindley-Milner language](../CTK-HM-001--hindley-milner-language/index.md)
- [CTK-DATALOG-001 — Incremental Datalog](../CTK-DATALOG-001--incremental-datalog/index.md)
