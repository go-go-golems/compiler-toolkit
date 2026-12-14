---
Title: "Reading notes for Nanopass Scheme compilation"
Ticket: CTK-NANOPASS-001
Status: active
Topics: [tooling, testing]
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources:
    - https://docs.racket-lang.org/nanopass/index.html
    - https://www.cs.tufts.edu/comp/150FP/archive/kent-dybvig/nanopass.pdf
Summary: "Primary sources and limits of the reproduction"
LastUpdated: 2026-12-13T20:58:00-05:00
WhatFor: "Locate the upstream contract behind the research question."
WhenToUse: "Before preparing independent reference fixtures."
---

# Reading notes for Nanopass Scheme compilation

[Nanopass Framework manual](https://docs.racket-lang.org/nanopass/index.html)

The manual distinguishes an input grammar from a successor grammar obtained by adding and removing productions. See also the public compiler example in tests/compiler.rkt.

[A Nanopass Infrastructure for Compiler Education](https://www.cs.tufts.edu/comp/150FP/archive/kent-dybvig/nanopass.pdf)

The original infrastructure paper motivates small changes per language. The proposed implementation makes the differences explicit as checked refinements of existing Core.

## Evidence from this checkout

The sample expanded to 58 procedures. Procedure 0 captured x directly and %wide-+ through a cell. See [the script](../scripts/01-probe.mjs) and [the recorded output](probe.txt). These notes summarize upstream sources. They do not redistribute them or establish results for an upstream test suite.
