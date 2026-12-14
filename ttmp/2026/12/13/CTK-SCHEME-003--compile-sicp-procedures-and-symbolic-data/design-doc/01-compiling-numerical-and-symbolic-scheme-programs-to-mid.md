---
Title: Compiling numerical and symbolic Scheme programs to Mid
Ticket: CTK-SCHEME-003
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/scheme/src/expand.ts
      Note: Lexical expansion
    - Path: repo://apps/scheme/src/library.ts
      Note: Compiled Scheme procedures
    - Path: repo://apps/scheme/src/lower.ts
      Note: Procedure dispatch and heap access
    - Path: repo://apps/scheme/src/numbers.ts
      Note: Exact and floating-point lowering
    - Path: repo://apps/scheme/src/text.ts
      Note: Interning compiled and generated symbols
ExternalSources: []
Summary: "Representation, scope and execution decisions for SICP programs."
LastUpdated: 2026-12-13T18:45:24.225211398-05:00
WhatFor: ""
WhenToUse: ""
---

# Compiling numerical and symbolic Scheme programs to Mid

## What the compiler needs to preserve

Consider a procedure that walks a symbolic sum. The expression `(car '(+ x 3))` must return the symbol `+`. The expression `(+ x 3)` must resolve the current meaning of `+` and call it. Looking up every identifier in both expressions would confuse program syntax with data. A second distinction arises in `(or (memq 'x terms) #f)`. A successful search yields the suffix beginning with `x`. Evaluating the search twice can repeat effects, and coercing the result to true loses its value.

The input is a closed Scheme program with the lexical forms of CTK-SCHEME-002, conditionals and short-circuiting connectives, quoted trees, mutable pairs, symbol tests, numerical procedures and operations on finite lists. Use signed 32-bit exact integers and finite double precision calculations, including integral exact division. Source examples that rely on the exact rational tower require further work. A result used in the differential suite is an integer or Boolean, so every engine can report the same tagged word. The Mid client can also inspect returned data in the module's memory.

## Representation and expansion

1. The reader recognizes apostrophe as quotation and preserves positions. Expansion recognizes quoted identifiers by spelling, interning symbols in the compilation unit. A host-object table would require imports in the generated Wasm and native module. Use the existing arena for two-word pairs and boxed floating-point values. Distinguish pointer kinds by the three low alignment bits. Leave the signed integer encoding and Boolean constants intact.
2. Expand `cond`, `and` and `or` into lexical bindings and `if`. This uses existing tail destinations and evaluates a test once. Fresh internal bindings are independent of user spellings. Adding three control operations to Mid would duplicate this logic.
3. Compile ordinary Scheme definitions for derived list operations. Include only dependencies that the user references, since always compiling the full library enlarges every procedure dispatcher. Resolve library names in their defining scope. A user definition of `map` takes precedence in its own body, while shadowing `car` in a caller must leave the library procedure intact.
4. Emit arithmetic and raw memory operations using the existing Mid builder and typed control labels. Keep numeric type checks in the generated program so that higher-order calls share the direct operators' semantics. A JavaScript helper would prevent independent native execution.

## Evidence

At reader and expansion level, check positions, shadowing and single evaluation. At Mid level, check aliases, improper lists, nested data, arithmetic boundaries, mutation and exact observable results. Include a deliberately wrong selector and verify that the test detects it before restoring the correct code. Compare trusted examples against Guile, WebAssembly and native code through the ticket gate. The independent SICP ticket maintains source selections, outcomes and gaps. A successful subset does not qualify the whole textbook.

## Later

- The full numeric tower needs representation and arithmetic for arbitrarily large magnitudes.
- Continuations and a bounded live heap need a separate lifetime analysis.
- Library import resolution and interactive redefinition need a program model beyond a closed file.

See [the pinned Scheme reports](../../CTK-SCHEME-001--research-a-scheme-frontend-for-compiler-toolkit/sources/SPECS.md) and [implementation diary](../log/01-implementation-diary.md).

## Implemented decisions

Generated symbols in Chapter 5 required a runtime intern table. Static-only indexing cannot represent new names. Literal and dynamic records share the same linked list of immutable UTF-8 spellings. Integer printing uses the ordinary Scheme library. Quasiquotation expands to constructors with one lexical depth counter for nested templates.

The simulator and evaluators also require `apply` from a list. The calling convention keeps the widest fixed parameter prefix in block arguments and carries a list for any surplus. This avoids allocating a complete argument list on every fixed-arity tail transfer. Rest bindings receive fresh list structure. A delayed stream uses a compiled closure with separate readiness and result cells.

The [implementation report](../analysis/01-compiling-scheme-procedures-and-symbolic-instructions-for-sicp.md) follows one symbolic label through the representation and records the comparison with the pinned corpus.
