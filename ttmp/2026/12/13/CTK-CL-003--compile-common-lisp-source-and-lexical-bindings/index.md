---
Title: Compile Common Lisp source and lexical bindings
Ticket: CTK-CL-003
Status: complete
Topics:
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/README.md
      Note: Public source interface
    - Path: repo://ttmp/2026/12/13/CTK-CL-003--compile-common-lisp-source-and-lexical-bindings/reference/01-compiling-common-lisp-source-and-preserving-multiple-values.md
      Note: Project report for publication
ExternalSources: []
Summary: Lower Common Lisp source and lexical binding through the multiple-value ABI.
LastUpdated: 2026-12-13T20:48:16.164873496-05:00
WhatFor: Replace manual case translations with executable input and comparable observations.
WhenToUse: Extending the Common Lisp syntax or reproducing the SBCL comparison.
---

# Compile Common Lisp source and lexical bindings

Compile Common Lisp text through the existing Mid function and nonlocal-exit protocol. Compare the same source with SBCL, retaining separate counts for ABI translations and compiled source. Start with the [design](design-doc/01-reading-source-and-preserving-lexical-values-in-mid.md), [implementation diary](log/01-common-lisp-source-diary.md), [tasks](tasks.md) and [history](changelog.md).

The earlier [calling convention](../CTK-CL-002--cross-function-common-lisp-values-and-exits/index.md) supplies the control machinery. Use the [HyperSpec archive](../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/SPECS.md) for the source semantics.

## Review and reproduction

The [technical report](reference/01-compiling-common-lisp-source-and-preserving-multiple-values.md) follows one function from source to encoded observations. The [application examples](../../../../../apps/common-lisp/README.md) show how to compile it. The [SBCL comparison](sources/ansi-output.txt) lists the 127 original expressions checked. Its [replay instructions](../../../../../apps/common-lisp/test/ANSI.md) distinguish that coverage from the earlier hand translations. The [local gate](sources/final-local.txt) passed both toolkit modes and native x86-64. Track the two-host checkpoint as r5541 until the final verdict arrives.
