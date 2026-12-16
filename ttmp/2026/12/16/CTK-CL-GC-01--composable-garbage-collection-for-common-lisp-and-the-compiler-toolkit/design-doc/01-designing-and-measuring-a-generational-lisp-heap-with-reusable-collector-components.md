---
Title: Designing and measuring a generational Lisp heap with reusable collector components
Ticket: CTK-CL-GC-01
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: A collector plan language, an executable observation experiment and a design for a bounded nursery.
LastUpdated: 2026-12-16T13:51:43.304108263-05:00
WhatFor: Teach a new runtime engineer how to make a safe, measurable change to the Common Lisp heap.
WhenToUse: Read before modifying the heap, root providers, scanner or collector selection.
---

# Designing and measuring a generational Lisp heap with reusable collector components

## 1. The question and the supported domain

When a Lisp request creates a list, the list may become unreachable before the next request. The package tables, functions and strings loaded from a saved image may survive thousands of requests. The current collector follows the entire reachable graph whenever the arena fills. If few newly allocated objects survive and old objects rarely acquire new children, a collector that visits only the newest part of the arena may reduce the cost of a pause. Both conditions require measurement.

The implementation target is one existing Common Lisp `World` with a single synchronous mutator. A mutator is the code that creates and changes objects between collections. The program can run on the VM, call generated code, restore or save a world, use weak references, attach host state and run with a finite word allowance. Collection starts only at the existing safe boundaries. A native helper may own a private initialization buffer. No collection can inspect that buffer in the middle of construction. The collector receives valid tagged words and registrations from this world. Imported images, native arrays, and embedding operations retain the existing validation at their boundaries.

The first experiment observes **completed full traces** in the Node host on graphs within the native scanner's index range. It measures which records survived and which references led to them. Its output is evidence for choosing the next experiment. An unobserved reference is never permission to omit a barrier.

### Reading order

1. Trace one allocation through the current heap. Establish exactly when a register, a temporary and a host field are live.
2. Learn the plan grammar from a minimal caller, an extension and a passive query.
3. Reproduce the observation experiment. Read a missed object as a correctness defect in the proposed discovery rule.
4. Implement a legal young cycle in stages, with full collection available at every unsupported boundary.
5. Compare against the simplest intervention, a larger initial arena, using the same program and the same memory budget.
