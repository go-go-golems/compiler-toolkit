---
Title: Async iterators and for await
Ticket: CTK-JS-ASYNC-ITER-001
Status: complete
Topics:
    - js
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/front/generate.ts
      Note: forOf, iteratorStep and closeIterator
    - Path: repo://apps/js/src/ir.ts
      Note: Iterator and property operations
    - Path: repo://apps/js/src/runtime.ts
      Note: Promise interoperation and host state
ExternalSources: []
Summary: Support for await...of over asynchronous and synchronous iterables, including async generators and cleanup.
LastUpdated: 2026-12-12T20:21:42.922271381-05:00
WhatFor: Plan async iterators and for await for CTK browser applications.
WhenToUse: Before implementing or reviewing CTK-JS-ASYNC-ITER-001.
---

# Async iterators and for await

**Medium priority.** Support for await...of over asynchronous and synchronous iterables, including async generators and cleanup. The design is ready for review. Implementation is open.

- [Design and implementation notes](design-doc/01-consume-and-produce-asynchronous-iterators.md)
- [Tasks](tasks.md)
- [Design diary](log/01-design-diary.md)
- [Standalone Node example](scripts/01-host.mjs)
- [JavaScript roadmap](../../../../../apps/js/ROADMAP.md)

## Evidence

An early break awaited producer cleanup before the next statement. The synchronous fallback unwrapped a Promise element. This is a host observation. CTK does not implement this feature yet.
