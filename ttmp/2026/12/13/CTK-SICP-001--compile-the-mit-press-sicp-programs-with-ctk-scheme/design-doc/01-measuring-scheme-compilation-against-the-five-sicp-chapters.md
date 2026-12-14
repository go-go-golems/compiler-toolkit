---
Title: Measuring Scheme compilation against the five SICP chapters
Ticket: CTK-SICP-001
Status: active
Topics:
    - testing
    - frontend
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T18:45:20.86954643-05:00
WhatFor: ""
WhenToUse: ""
---

# Measuring Scheme compilation against the five SICP chapters

## Input and measurement

Compile closed selections of the [MIT Press second edition code](../sources/README.md) using the actual Scheme frontend. Each selection contains exact lines from one chapter, a described prelude if needed and an invocation that yields a scalar answer. Compare with Guile, then verify the result in CTK Mid, WebAssembly and the native host. Guile only executes reviewed cases from pinned files. Check hashes before evaluation.

There are 107, 233, 184, 268 and 125 lines beginning with `(define ` respectively. These 917 sites include alternate versions, incomplete exercises and redefinitions of primitives. Count distinct included sites alongside whole program results. A site included in a compilation may contain branches that the probe never executes. Keep failures visible in the report. A passing example in the evaluator chapter establishes only the operations called by that example.

## Selection and delivery

The simplest approach would evaluate each chapter as a unit. Chapter 1 warns about redefinition of addition and chapter 4 calls a driver loop. Use a versioned list of source spans instead. It preserves names, binding and source bodies without a second Scheme reader or a heuristic dependency resolver. Hand translations could mask missing Scheme features.

Make each program usable through the Scheme CLI. Use the same protocol as CTK-SCHEME-002 for cross-engine probes. Run the Guile comparison as a ticket suite on the host with Guile. Keep original diagnostics for any probe that cannot compile. Use chapter-level pass counts for this selection and report the unselected remainder separately.

## Later

- Interactive evaluator sessions require a portable input/output contract.
- Painter rendering needs a graphics host and observable drawing tests.
- Concurrent examples need an explicit scheduling model.
- Additional variants and exercises need reviewed dependency selections and independent invocations.
