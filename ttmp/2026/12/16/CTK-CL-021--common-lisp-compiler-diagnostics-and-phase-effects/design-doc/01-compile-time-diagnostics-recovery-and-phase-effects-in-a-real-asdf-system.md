---
Title: Compile-time diagnostics, recovery and phase effects in a real ASDF system
Ticket: CTK-CL-021
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Explore how compile-time conditions, dynamic handlers and ASDF phase effects determine a build outcome."
LastUpdated: 2026-12-16T03:25:03.802757082-05:00
WhatFor: "Understand and implement diagnostic ownership during compilation."
WhenToUse: "Read before editing Conditions, COMPILE or COMPILE-FILE."
---

# Compile-time diagnostics, recovery and phase effects in a real ASDF system

## 1. The build decision

A caller of Common Lisp's `COMPILE-FILE` receives the output pathname and two additional values. A build driver can use those values to decide whether to install a compiled module. The meaning of the two values therefore matters even when the generated function computes the correct answer. A compiler that records every signaled condition before Lisp's handlers run can report failure for a macro that handled its own expected condition. A compiler that records conditions only after all the handlers return can miss a warning that the caller muffled. We will measure both behaviors before editing the language implementation.

**Supported inputs.** This ticket covers compilation of trusted Lisp source already supported by the CTK reader, valid `COMPILE` function names and lambda expressions, and files on a Session's explicit provider. The measurements also include an intentionally malformed generated expression to evaluate compiler diagnostics and the ability of a Lisp build driver to recover. That is a diagnostic use case. We will not count an implementation's exact reaction to malformed source as an ANSI conformance result.

The [Common Lisp HyperSpec description of `COMPILE`](https://www.lispworks.com/documentation/HyperSpec/Body/f_cmp.htm) and [`COMPILE-FILE`](https://www.lispworks.com/documentation/HyperSpec/Body/f_cmp_fi.htm) defines the two diagnostic values in terms of conditions the compiler detected. A detected style warning sets only the first flag. A detected non-style warning or error sets both. A clean compilation returns two false flags. The primary result differs between each operation and each name convention.

| Operation | Primary value on success | Diagnostic pair |
|---|---|---|
| `(compile nil lambda-expression)` | Compiled function | Warnings, failure |
| `(compile name lambda-expression)` | Name whose global definition was updated | Warnings, failure |
| `(compile-file path)` | Output truename | Warnings, failure |

[Section 3.2.5](https://www.lispworks.com/documentation/HyperSpec/Body/03_be.htm) permits compiler handlers and implementation-specific error recovery. A compiler need not use the same continuation policy as SBCL. [`WITH-COMPILATION-UNIT`](https://www.lispworks.com/documentation/HyperSpec/Body/m_w_comp.htm) governs deferred activity. CTK currently issues diagnostics immediately, so introducing queues and a new warning policy would change another concern.

## 2. Questions to settle first

Run one Lisp probe source on the unmodified CTK branch and on SBCL. Isolate each compiler's files. Capture every value returned, the conditions visible outside the compiler and whether the next clean compile is usable. Preserve the failing output. A test harness that only checks a non-null pathname could miss a diagnostic entirely.

1. Does a local handler inside the expander prevent the diagnostic from reaching the caller and from setting the flags?
2. Does an outward warning still count if the caller transfers through a muffle restart?
3. Does a nested `COMPILE` contribute to its own flags, to both, or to neither?
4. Can a Lisp handler around compilation catch an error in an invalid generated form?
5. Can the same session compile and install the corrected definition after that error?

The initial candidate for the application experiment is a small ASDF system with a package, a schema expander, a generated codec and a client. Record the compile, load and execution events separately, compare its observable behavior with SBCL, edit one producer and repeat. Follow the [top-level processing rules](https://www.lispworks.com/documentation/HyperSpec/Body/03_bca.htm) when distinguishing situations active in `EVAL-WHEN`. The existing [phase tests](../../../../../../apps/common-lisp/test/phases.test.ts) enumerate the table. Our application experiment must exercise the composition of those rules across files.
