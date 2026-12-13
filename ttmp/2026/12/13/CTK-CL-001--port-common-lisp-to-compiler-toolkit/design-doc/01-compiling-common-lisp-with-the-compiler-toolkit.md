---
Title: Compiling Common Lisp with the Compiler Toolkit
Ticket: CTK-CL-001
Status: active
Topics:
    - backend
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "How a Common Lisp implementation could use CTK, with an executable transfer experiment compared to SBCL."
LastUpdated: 2026-12-13T17:05:12.060185031-05:00
WhatFor: ""
WhenToUse: ""
---

# Compiling Common Lisp with the Compiler Toolkit

A Common Lisp function may deliver zero values, one value or several. A caller that requires one value uses the first and substitutes `NIL` if the function delivered none. A caller that collects all the values can distinguish an empty result from one `NIL`. This difference reaches the calling convention. It also reaches cleanup code, because a function can leave a protected region with several values that must survive a call made by the cleanup.

This study explains how to build a Common Lisp implementation on the Compiler Toolkit (CTK). CTK supplies programmable intermediate representations, analysis and rewriting, and a shared low-level intermediate representation called Mid. The language implementation must specify bindings, values, execution context and object lifetimes. The feasibility question is which of those responsibilities can be expressed with the toolkit's existing primitives.

## 1. An executable question

Consider the [Common Lisp definition of `UNWIND-PROTECT`](https://www.lispworks.com/documentation/HyperSpec/Body/s_unwind.htm). Cleanup executes when control leaves the protected computation. A normal cleanup leaves the pending result intact. A new transfer from cleanup can supersede it. If the protected form established a temporary binding, the binding's lifetime determines which value the cleanup can observe. A test of the final integer alone therefore loses evidence.

The investigation uses a single-threaded, bounded subset. The first experiment asks whether Mid block parameters can express pending destinations, result counts, values and the relevant dynamic state. A second question is how the general design must change when a callee cannot know the number of values in advance. The distinction between these questions prevents a proof about a fixed-width prototype from becoming an accidental restriction on the language.
