---
Title: Full Chibi corpus and Scheme coverage accounting
Ticket: CTK-SCHEME-004
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T19:09:12.564820599-05:00
WhatFor: ""
WhenToUse: ""
---

# Full Chibi corpus and Scheme coverage accounting

## Scope and questions

Which assertions in [Chibi's R7RS-small suite](https://github.com/ashinn/chibi-scheme/blob/3e5654a8226770679848c692fc14f228a8c57269/tests/r7rs-tests.scm) can CTK Scheme execute successfully today? Where does the compiler reject the inputs, return wrong values, or lack an observation? The input is this exact revision, with its helper definitions, comments and layout. The [standard](https://standards.scheme.org/) defines the language. An assertion count measures this particular suite. It cannot establish completeness of language coverage. SICP remains a separate application workload.

## Evidence and granularity

The existing 27-case selection checks integer and Boolean literals. Counting lines that start with `(test ` is cheap, but counts macro templates once and misses nested calls. Use the pinned Chibi implementation to run the original source and then log one event per evaluated assertion. Associate each event with its enclosing top-level source line and position within that form. Keep numeric and read syntax under section 6.13 as the upstream grouping specifies. Use a clean synthetic process environment for system tests and a fresh build directory. Check the archive digest and compare source bytes before execution.

## CTK execution

Compiling the entire file once would stop at its imports. Instead isolate each top-level test form with its required setup. Keep lexical scope and mutation order within the form. CTK's ordinary Scheme compiler and Mid runner evaluate the expression. A host comparison uses the independent expected value from Chibi. Leave observations which require unavailable harness behavior visible. Preserve failure diagnostics and source locations. Tests must protect individual passing cases, because equal aggregate counts can conceal regressions.

## Review surface

Check in the reference data alongside the upstream file and license so normal tests need no network or external Scheme. A section table plus per-assertion records supports offline review without a new application. Regenerate the reference in the ticket gate and rerun the application through its existing checks-on and checks-off gate.

## Later

- Additional Scheme runtime features need separate implementation and measurements against this baseline.
- Native and Wasm comparisons require their own execution and value capture. This survey targets the default Scheme run path.
- A requirements matrix for individual R7RS clauses would need a separate audit of the test suite.
