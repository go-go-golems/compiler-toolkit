---
Title: Direct Scheme calls, tail transfers and closure identity
Ticket: CTK-SCHEME-006
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T21:00:46.264636104-05:00
WhatFor: ""
WhenToUse: ""
---

# Direct Scheme calls, tail transfers and closure identity

## Input and observable behavior

Every closed program accepted at 5490a1b is in scope. This includes first-class procedures, mutable bindings, fixed and rest parameters, `apply`, recursive groups, imported services and the explicit continuation representation. Preserve the order in which the operator and operands execute, object identity, mutations, arity behavior, and proper tail transfers. The work changes the representation of executable code. It adds no source form.

The baseline compiled the 55 SICP programs into 3,695 procedure bodies behind 487 Mid switches. They produced 1,349,655 Wasm bytes in total and advanced their allocation cursors by 303,544 bytes across one invocation of each program. These counts exclude reserved unused pages. The corpus includes the Chapter 5 compiler and the earlier evaluators.

## Select a target

The simplest change is to add a direct branch to an existing block of `apply`. Such a branch helps only tail calls originating inside the dispatcher. It retains the dispatcher for ordinary calls and exposes all bodies to one large control-flow graph. Instead declare Mid procedures before defining bodies. Use `mid.program`, `tableIndex`, `typeIndex` and the existing Mid direct and indirect tail operations. The probe in `scripts/calls.mjs` returned 42 through a private i64 table target on Mid and Wasm.

```text
expand → optional continuation conversion → inspect lexical bindings
  known operator and exact arity    → direct call or tail transfer
  same procedure in tail position  → loop with new arguments
  dynamic operator                 → evaluate closure and operands
                                   → check procedure tag and index its code
                                   → typed indirect call or tail transfer
```

A lexical binding is the identity used for analysis. Do not infer a target from its spelling. A single `set!` makes that location mutable even when it occurs inside another closure. Recursive cells are not themselves proof of a write. Distinguish initialization from subsequent assignment. A forward reference that might execute before initialization must still read its cell. An immediately applied lambda has known code without consulting any name.

## Preserve the environment

A code ID does not identify an activation. Two calls to a closure factory produce different environments. Keep the tagged closure and the existing argument-count, overflow-list and fixed-prefix protocol wherever a procedure can escape. A call with known code may still have to pass that closure. Its operand evaluation must preserve the original operator if an operand changes its binding.

For a lambda used solely as the operator of exact calls, pass the captured words as additional arguments and omit the closure and binding cell. The simplest safe alternative keeps every captured closure. It misses inner recursive loops and local helpers, which are common in Scheme. Mutable captures travel as locations. Account for captures needed by a sibling caller or a nested closure, and keep specialization conservative whenever availability cannot be proved. A self transfer can reuse the current environment only when the binding identifies the same activation. Initialize new mutable parameter locations on re-entry so closures from the previous iteration retain their own values.

## Measurement and acceptance

- `scripts/calls.mjs` records Mid operation counts, actual allocated arena bytes and Wasm size. Compare each scalar result against the earlier independent Guile record before counting it.
- Run the existing SICP gate to re-execute Guile, Mid, Wasm and native x64 on the original 55 programs. Run the complete Scheme workspace in both modes including isolated and whole-source Chibi checks.
- Use the reserved timing device on uu through `tools/bench/uu.sh`. The four inputs exercise recursion, streams, the metacircular evaluator and the Chapter 5 compiler. Each sample includes host launch and protocol overhead. Double the batch until measured launch is below one percent of the pilot interval. Use the repository's three-round median and check every result. This is an end-to-end call measurement.
- Evaluate performance and size separately from correctness. Record any increase, including costs due to more function boundaries.

## Later

- Profile-guided polymorphic targets require training evidence.
- Inlining changes code size and needs a separate cost study.
- General garbage collection remains independent of the decision to allocate a closure.
