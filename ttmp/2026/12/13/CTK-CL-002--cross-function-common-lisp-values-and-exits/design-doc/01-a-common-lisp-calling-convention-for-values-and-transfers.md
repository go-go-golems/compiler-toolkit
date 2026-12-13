---
Title: A Common Lisp calling convention for values and transfers
Ticket: CTK-CL-002
Status: active
Topics:
    - backend
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Lower Common Lisp multiple values, catch and cleanup across separate Mid functions."
LastUpdated: 2026-12-13T17:25:06.139476073-05:00
WhatFor: ""
WhenToUse: ""
---

# A Common Lisp calling convention for values and transfers

## Question and scope

In [the preceding study](../../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/design-doc/01-compiling-common-lisp-with-the-compiler-toolkit.md), the compiler could name both pending results directly in the same function. A cleanup that calls another function cannot depend on those names. What storage stays live across the call and who decides whether a new result replaces the old one?

Milestone A accepts a closed, single-threaded program expressed as typed forms. It supports direct fixed-arity calls, integer arguments, special variables, equality branches, ordered effects, multiple values, keyword catch and throw, and nested protected regions. Every integer input and intermediate must fit signed 64 bits. Every executed throw addresses a live catch. The program has bounded stack use. The input represents already read and resolved source. The frontend reader, generic dispatch, heap objects and moving collection belong to later milestones.

Use the existing Mid program builder, control labels and shadow-stack frames. Lower each source definition to a separate Mid function. A call takes pointers to the dynamic context, argument vector and caller-owned result area. Each definition knows its exact arity. There is no closure payload in this profile. The general design's dynamic argument count and closure slot have no consumer yet. A call returns a single `i32`, zero for normal completion and a nonzero active destination for a transfer. Store a count and aligned `i64` values through the result pointer. Size all result areas from the largest producer in the closed program. This supports larger return sequences without allocating an arbitrary array in every frame.

A context entry stores the innermost destination for each keyword tag. A catch saves the old entry, gives its activation a distinct token, executes its body and restores the previous entry on every completion. A special binding uses the same save and restore discipline. A protected body writes directly to its caller's area. Cleanup uses a distinct area in the enclosing function's frame. If cleanup returns normally, ignore its results and resume the pending completion. If it transfers outward, copy its result sequence and propagate its destination. A nested transfer caught inside cleanup therefore leaves the protected result intact.

The simplest alternative would be to use one global result buffer. In that scheme an ordinary cleanup destroys pending values. Returning a fixed vector from each internal function would require every function signature to change with the largest producer. Passing storage explicitly avoids both problems. An exported harness can still report a fixed observation vector to CTK hosts.

Compare the same program with SBCL, preserving ordered writes as well as counts and values. Use the standard app gate to exercise Mid and Wasm behavior in both checks modes, with a local differential suite for SBCL. Record exact commands, observations and limits below as implementation proceeds.
