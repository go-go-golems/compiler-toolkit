---
Title: Compile guarded scalar control flow for native Common Lisp
Ticket: CTK-CL-022
Status: active
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Measure native service transfers and compile private arithmetic loops through Mid SSA.
LastUpdated: 2026-12-16T03:25:28.008687761-05:00
WhatFor: Guard exact arithmetic and retain a correct ordinary fallback for general Common Lisp.
WhenToUse: Review the proof of entry specialization or compare native compiler costs.
---

# Compile guarded scalar control flow for native Common Lisp

The [design and implementation guide](design-doc/01-compiling-complete-arithmetic-loops-with-guarded-native-regions.md) follows a counted sum through macro expansion, checked bytecode, lexical flow and native Mid. The aim is to preserve Lisp effects and exact packets while keeping local control in generated code.

- [Counted programs](scripts/00-cases.mjs) and [measured service traffic](sources/00-scalar.txt)
- [Mid construction experiment](scripts/01-ssa.mjs) and [late fallback results](sources/01-scale.txt)
- [Implementation diary](log/01-implementation-diary.md)
- [Tasks](tasks.md)
