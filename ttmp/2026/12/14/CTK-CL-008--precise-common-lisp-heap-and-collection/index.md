---
Title: Precise Common Lisp heap and collection
Ticket: CTK-CL-008
Status: complete
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/heap.ts
      Note: Managed object representation and precise collection
    - Path: repo://apps/common-lisp/test/heap.test.ts
      Note: Graph, scalar and schedule experiments
ExternalSources: []
Summary: Stable handles, typed layouts, precision and lifetime in a Common Lisp world.
LastUpdated: 2026-12-14T23:56:37.094835959-05:00
WhatFor: Implement and validate CTK-CL-008.
WhenToUse: When integrating heap consumers or reviewing collection behavior.
---

# Precise Common Lisp heap and collection

A persistent Common Lisp world needs references that remain valid across evaluations and a precise rule for reclaiming temporary data. CTK-CL-008 defines the storage and collection protocol shared by the reader, compiler and world. Generated Mid frame integration is a later boundary.

- [Design and implementation guide](design-doc/01-precise-collection-and-stable-references-in-a-persistent-lisp-world.md)
- [Implementation diary](log/01-heap-design-and-implementation-diary.md)
- [First draft review](sources/guide-review.txt)
- [Work items](tasks.md) and [changes](changelog.md)
