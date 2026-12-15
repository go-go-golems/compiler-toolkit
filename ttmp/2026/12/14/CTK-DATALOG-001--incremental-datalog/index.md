---
Title: Incremental Datalog
Ticket: CTK-DATALOG-001
Status: complete
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/datalog/src/execute.ts
      Note: Shared recursive evaluator
    - Path: repo://apps/datalog/src/incremental.ts
      Note: Net edits and component scheduling
    - Path: repo://apps/datalog/src/plan.ts
      Note: Physical plans with disjoint logical pivots
    - Path: repo://apps/datalog/test/incremental.test.ts
      Note: Exhaustive graph comparisons
    - Path: repo://apps/minikanren/src/tables.ts
      Note: Implementation boundary discussed in the guide
    - Path: repo://apps/query/src/dpccp.ts
      Note: Implementation boundary discussed in the guide
    - Path: repo://apps/query/src/planner.ts
      Note: Implementation boundary discussed in the guide
    - Path: repo://packages/toolkit/src/std/graph.ts
      Note: Implementation boundary discussed in the guide
ExternalSources: []
Summary: Compile recursive rules and maintain their results.
LastUpdated: 2026-12-14T18:52:41.46164937-05:00
WhatFor: Plan and review the implementation.
WhenToUse: During design, implementation and qualification.
---

# Incremental Datalog

[Read the implementation guide](design-doc/01-compile-recursive-rules-and-maintain-their-results.md) · [Tasks](tasks.md) · [Diary](log/01-investigation-diary.md) · [Changelog](changelog.md)

## Baseline

The guide targets merged main `a2ec1af`. Implementation landed in the private [Datalog workspace](../../../../../apps/datalog/README.md). Local x64 Gate checks and the uu timing study passed. [r6809](../CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/sources/clients.log) passed 20 cases per mode on both native hosts. The [HM allocator](../../../../../apps/hm/examples/allocate.ts) uses the recursive planner for reachable reads. The chain model needed six indexed probes instead of fourteen. Deletions require attention to cyclic self-support.

## Implementation and verification

- [Implementation diary](log/02-implementation-diary.md) with commits, design decisions and timings
- [Local x64 verdict](sources/gate-2.txt) for the typecheck and 20 tests in each checks mode
- [Timing request r6787](sources/timing.log), [per-round measurements](sources/ctk-datalog-001-v1.jsonl) and [timing harness](scripts/measure.mjs)
- [Parser](../../../../../apps/datalog/src/parser.ts), [join planning](../../../../../apps/datalog/src/plan.ts), [recursive executor](../../../../../apps/datalog/src/execute.ts) and [database](../../../../../apps/datalog/src/incremental.ts)

## Evidence

[Calculation](scripts/probe.mjs) · [Observed output](sources/probe.txt) · [Shared Gate setup](../CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/gate/85-studies.ts)

OK: uploaded CTK-DATALOG-001 Incremental Datalog.pdf -> /ai/2026/12/14/Compiler-Toolkit

## Related work

- [CTK-ARCH-005 — Qualification and post-refactoring architecture review](../CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/index.md)
- [CTK-HM-001 — Hindley-Milner language](../CTK-HM-001--hindley-milner-language/index.md)
- [CTK-MATCH-001 — Pattern matching compiler](../CTK-MATCH-001--pattern-matching-compiler/index.md)
