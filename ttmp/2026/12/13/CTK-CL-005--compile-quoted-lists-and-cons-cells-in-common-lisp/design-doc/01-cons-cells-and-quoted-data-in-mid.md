---
Title: Cons cells and quoted data in Mid
Ticket: CTK-CL-005
Status: active
Topics:
    - testing
    - backend
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/atoms.ts
      Note: Literal image and host decoding
    - Path: repo://apps/common-lisp/src/cons.ts
      Note: Allocation and selection in Mid
    - Path: repo://apps/common-lisp/test/lists.test.ts
      Note: Cross-engine list checks
ExternalSources: []
Summary: Compile list data and measure the effect across the ANSI suite.
LastUpdated: 2026-12-13T21:15:37.865667519-05:00
WhatFor: Measure immutable list support in the Common Lisp frontend.
WhenToUse: Reviewing CTK-CL-005.
---

# Cons cells and quoted data in Mid

## Domain

Compile trusted programs in the CTK-CL-003 single-package subset extended with immutable, acyclic cons cells. Quoted data includes integers, symbols, NIL, proper lists, nested lists and dotted pairs. The new constructors consume primary values from left to right. Selectors may receive a cons or NIL. Predicates and structural equality apply to values of the supported subset. Recursion and lexical bindings must fit the existing shadow stack. The host decodes results with the current linear memory before invoking the program again.

## Choosing a representation

A source rewrite to nested calls of CONS is tempting for QUOTE. It allocates every time the expression executes and loses stable identity on repeated calls to the same literal. Instead emit a compact static image of tagged words using Mid data segments. Reserve page zero for the existing stack. Place literal and newly allocated pairs after it. Each cell uses two i64 slots, so the address is 16-byte aligned. Keep the integer encoding even, assign symbols the low bits 01 and cons addresses 11. This leaves the full signed 63-bit source integer domain intact.

For runtime allocation, a fixed number of additional pages would impose a new capacity limit. Use the existing Mid memory operations to grow when a cell crosses the current end. Keep allocation state local to a call of run. CTK's Scheme compiler has the same per-run lifetime and DataView observation mechanism. Its variable-size allocator, closure and numeric tags are tied to Scheme. This frontend needs only a fixed-size cell and already owns a context with distinct stack semantics. Keep the app-level tag logic separate and share the existing Mid memory and control APIs.

Reuse the resolver's primary bindings and operand evaluation to preserve effects. Assemble the list spine from right to left only after its operands have been evaluated. Selectors consume one value. EQ and EQL can use word equality in the supported domain. EQUAL additionally compares nested pair structure. Decode to objects with car and cdr fields so a dotted tail, shared substructure, and nested data are observable. Printing Lisp text alone would lose sharing and prevent object-level assertions.

## Evidence

Use both workspace test modes, Mid execution, WebAssembly memory observation and native projections from compiled programs. Reuse CTK-CL-004's full registry gate and preserve its baseline files. Classify new accepted cases before extending the SBCL allowlist. A supported harness function must have a real definition, recorded separately in the ledger. A signature-only probe never counts as verification. Compare against both SBCL evaluation and the upstream expected values, including all secondary results.

## Later

- Mutating cons cells and circular structures require additional identity and error semantics.
- Escaping objects across independent invocations require a persistent allocation policy.
- General test macros and condition assertions require an extended harness and observation protocol.
