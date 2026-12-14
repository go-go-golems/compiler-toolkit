---
Title: Hindley-Milner language
Ticket: CTK-HM-001
Status: complete
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/hm/src/index.ts
      Note: Graph and public type constructors
    - Path: repo://apps/hm/src/specialize.ts
      Note: Substitution and specialization ownership
    - Path: repo://apps/hm/test/corpus.test.ts
      Note: Context pairs and CLI probes
    - Path: repo://apps/minikanren/src/unify.ts
      Note: Implementation boundary discussed in the guide
    - Path: repo://apps/typed/src/frontend/parser.ts
      Note: Implementation boundary discussed in the guide
    - Path: repo://packages/mid/src/program.ts
      Note: Implementation boundary discussed in the guide
    - Path: repo://packages/toolkit/src/stages.ts
      Note: Implementation boundary discussed in the guide
ExternalSources: []
Summary: From type inference to specialized executable functions.
LastUpdated: 2026-12-14T18:52:40.629754019-05:00
WhatFor: Plan and review the implementation.
WhenToUse: During design, implementation and qualification.
---

# Hindley-Milner language

[Read the implementation guide](design-doc/01-from-type-inference-to-specialized-executable-functions.md) · [Tasks](tasks.md) · [Diary](log/01-investigation-diary.md) · [Changelog](changelog.md)

## Baseline

The guide targets merged main `a2ec1af`. The [HM workspace](../../../../../apps/hm/README.md) implements the language and interpreter. [r6809](../CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/sources/clients.log) passed 33 cases in each checks mode on uu and bling. The [slot allocator](../../../../../apps/hm/examples/allocate.ts) combines all three applications. See the [compiled example](../../../../../apps/hm/examples/slots.ts). A demand cache reduced nine body visits to four emitted versions for the example. Closed types identify code, while environments identify captured values.

## Implementation

See the [implementation diary](log/02-implementation-diary.md), [local verdict](sources/example.log) and [compiler measurements](sources/example.txt). The implemented cache recorded seven requests including the three cache hits. The earlier arithmetic model counts nine visits under naive independent expansion.

## Evidence

[Calculation](scripts/probe.mjs) · [Observed output](sources/probe.txt) · [Shared Gate setup](../CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/gate/85-studies.ts)

OK: uploaded CTK-HM-001 Hindley Milner compiler.pdf -> /ai/2026/12/14/Compiler-Toolkit

## Related work

- [CTK-ARCH-005 — Qualification and post-refactoring architecture review](../CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/index.md)
- [CTK-DATALOG-001 — Incremental Datalog](../CTK-DATALOG-001--incremental-datalog/index.md)
- [CTK-MATCH-001 — Pattern matching compiler](../CTK-MATCH-001--pattern-matching-compiler/index.md)
