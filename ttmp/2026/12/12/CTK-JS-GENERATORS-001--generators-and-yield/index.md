---
Title: Generators and yield
Ticket: CTK-JS-GENERATORS-001
Status: complete
Topics:
    - js
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/bytecodes.ts
      Note: Suspension and resumption instruction shapes
    - Path: repo://apps/js/src/front/generate.ts
      Note: Yield refusal, finally and iterator close
    - Path: repo://apps/js/src/runtime.ts
      Note: Host closure construction
    - Path: repo://apps/js/src/translate.ts
      Note: Control flow and exception edges
ExternalSources: []
Summary: Run generator functions as independent resumable iterators with next, throw, return and yield delegation.
LastUpdated: 2026-12-12T20:21:42.467946758-05:00
WhatFor: Plan generators and yield for CTK browser applications.
WhenToUse: Before implementing or reviewing CTK-JS-GENERATORS-001.
---

# Generators and yield

**Medium priority.** Run generator functions as independent resumable iterators with next, throw, return and yield delegation. The design is ready for review. Implementation is open.

- [Design and implementation notes](design-doc/01-resume-generators-through-next-throw-and-return.md)
- [Tasks](tasks.md)
- [Design diary](log/01-design-diary.md)
- [Standalone Node example](scripts/01-host.mjs)
- [JavaScript roadmap](../../../../../apps/js/ROADMAP.md)

## Evidence

Returning while suspended yielded cleanup first and then completed with the pending return value. This is a host observation. CTK does not implement this feature yet.
