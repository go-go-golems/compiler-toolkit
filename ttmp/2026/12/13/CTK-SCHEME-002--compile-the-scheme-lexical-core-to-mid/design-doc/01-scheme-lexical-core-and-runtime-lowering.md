---
Title: Scheme lexical core and runtime lowering
Ticket: CTK-SCHEME-002
Status: active
Topics:
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T17:25:14.852369748-05:00
WhatFor: ""
WhenToUse: ""
---

# Scheme lexical core and runtime lowering

## What the milestone implements

Compile closed, single-file Scheme programs with a final integer or Boolean expression through public CTK packages. Follow [the Scheme study](../../CTK-SCHEME-001--research-a-scheme-frontend-for-compiler-toolkit/design-doc/01-compiling-scheme-with-the-compiler-toolkit.md) and [R7RS small expressions](https://standards.scheme.org/corrected-r7rs/r7rs-Z-H-6.html) for binding and evaluation. Code is private to `apps/scheme`. No changes to a shared calling convention or target are needed.

The input uses proper lists, line comments, identifiers, decimal signed 32-bit exact integers and Booleans. The first language includes named procedure and variable definitions, fixed arity procedures, sequencing, lexical mutation, ordinary and named `let`, `let*`, `letrec*`, branching and arithmetic. The reference environment supplies the selected base library. A small positional `syntax-rules` subset illustrates hygienic expansion. Resolve use-site names and definition-site references separately. A local `+` must override the addition primitive in user code without changing its meaning inside a macro defined outside the binding.

## Decisions

**Control.** A single Mid dispatch function has a typed block parameter for the closure, argument count and each argument up to the largest call shape. A switch on closure code selects a procedure body. Tail applications transfer directly to the dispatch header, whereas non-tail applications call the dispatch function and use its result. This extends the study's local group to all closures in a closed program. The simplest alternative, direct recursive application, consumes a native or interpreter frame per tail call. An explicit heap continuation dispatcher would also support resumption, but this milestone has no capture of control.

**Storage.** Resolve names before lowering. Keep immutable local values in SSA. Copy free values into closures and store recursive or mutated bindings in shared locations. A nested lambda may need to relay a cell to its own children even if it never reads that cell. Represent a source integer, Boolean or closure by a tagged `i64`. Use linear memory for captured fields and mutable cells, with storage reclaimed as a unit at the end of an invocation. The lifetime is enough for escaping procedures inside a closed program. Repeated dynamic allocation still grows retained memory and requires a tracing collector for long-running programs.

**Evidence.** Check behavior against independent Guile execution on the example sources. Include the nested-caller counterexample from the previous ticket, a repeated tail transfer, lexical shadowing, shared state between sibling closures and a macro capture test. Verify both Mid SSA and Mid types. Test outputs on compiled artifacts. Do not gate graph text or machine code identity.

## Later

- Precise moving collection and pressure testing belong with a long-lived runtime.
- First-class continuations need explicit reifiable return records and dynamic environments.
- Arbitrary-precision arithmetic, compound literals, general macros and library loading require wider language coverage.
