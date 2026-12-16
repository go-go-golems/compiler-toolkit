---
Title: Compile guarded scalar control flow for native Common Lisp
Ticket: CTK-CL-022
Status: complete
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/native-arithmetic.ts
      Note: Checked arithmetic for speculative value computation
    - Path: repo://apps/common-lisp/src/world/native-loop.ts
      Note: Static proof and Mid emission for fixed shape control flow
    - Path: repo://apps/common-lisp/src/world/native.ts
      Note: Selection and observer timing
    - Path: repo://apps/common-lisp/test/native-loop.test.ts
      Note: Execution guards, replay, packets and restored session tests
ExternalSources: []
Summary: Measure native service transfers and compile private arithmetic loops through Mid SSA.
LastUpdated: 2026-12-16T05:35:46.730211676-05:00
WhatFor: Guard exact arithmetic and retain a correct ordinary fallback for general Common Lisp.
WhenToUse: Review the proof of entry specialization or compare native compiler costs.
---

# Compile guarded scalar control flow for native Common Lisp

The [design and implementation guide](design-doc/01-compiling-complete-arithmetic-loops-with-guarded-native-regions.md) follows a counted sum through macro expansion, checked bytecode, lexical flow and native Mid. The aim is to preserve Lisp effects and exact packets while keeping local control in generated code.

- [Counted programs](scripts/00-cases.mjs) and [measured service traffic](sources/00-scalar.txt)
- [Mid construction experiment](scripts/01-ssa.mjs) and [late fallback results](sources/01-scale.txt)
- [Implementation diary](log/01-implementation-diary.md)
- [Tasks](tasks.md)
