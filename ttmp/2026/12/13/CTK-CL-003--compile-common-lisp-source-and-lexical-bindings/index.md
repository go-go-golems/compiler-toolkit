---
Title: Compile Common Lisp source and lexical bindings
Ticket: CTK-CL-003
Status: active
Topics:
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Lower Common Lisp source and lexical binding through the multiple-value ABI."
LastUpdated: 2026-12-13T18:45:12.906157609-05:00
WhatFor: "Replace manual case translations with executable input and comparable observations."
WhenToUse: "Extending the Common Lisp syntax or reproducing the SBCL comparison."
---

# Compile Common Lisp source and lexical bindings

Compile Common Lisp text through the existing Mid function and nonlocal-exit protocol. Compare the same source with SBCL, retaining separate counts for ABI translations and compiled source. Start with the [design](design-doc/01-reading-source-and-preserving-lexical-values-in-mid.md), [implementation diary](log/01-common-lisp-source-diary.md), [tasks](tasks.md) and [history](changelog.md).

The earlier [calling convention](../CTK-CL-002--cross-function-common-lisp-values-and-exits/index.md) supplies the control machinery. Use the [HyperSpec archive](../CTK-CL-001--port-common-lisp-to-compiler-toolkit/sources/SPECS.md) for the source semantics.
