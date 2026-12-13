---
Title: Classes, inheritance, super and private fields
Ticket: CTK-JS-CLASSES-001
Status: complete
Topics:
    - js
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/front/generate.ts
      Note: Expression, statement and super refusals
    - Path: repo://apps/js/src/front/scopes.ts
      Note: Class declarations and private environments
    - Path: repo://apps/js/src/ir.ts
      Note: Property definitions and calls
    - Path: repo://apps/js/src/runtime.ts
      Note: Host constructors, closures and receiver identity
ExternalSources: []
Summary: Support JavaScript classes with lexical private names, inheritance and receiver-correct super operations.
LastUpdated: 2026-12-12T20:21:42.004353552-05:00
WhatFor: Plan classes, inheritance, super and private fields for CTK browser applications.
WhenToUse: Before implementing or reviewing CTK-JS-CLASSES-001.
---

# Classes, inheritance, super and private fields

**High priority.** Support JavaScript classes with lexical private names, inheritance and receiver-correct super operations. The design is ready for review. Implementation is open.

- [Design and implementation notes](design-doc/01-compile-class-bodies-and-preserve-receiver-semantics.md)
- [Tasks](tasks.md)
- [Design diary](log/01-design-diary.md)
- [Standalone Node example](scripts/01-host.mjs)
- [JavaScript roadmap](../../../../../apps/js/ROADMAP.md)

## Evidence

A prototype lookalike passed instanceof but failed the private brand check. The derived method called the base with the real receiver. This is a host observation. CTK does not implement this feature yet.
