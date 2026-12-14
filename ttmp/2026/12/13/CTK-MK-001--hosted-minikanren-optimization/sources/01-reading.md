---
Title: "Reading notes for Hosted miniKanren optimization"
Ticket: CTK-MK-001
Status: active
Topics: [tooling, testing]
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources:
    - https://pkgs.racket-lang.org/package/hosted-minikanren
    - https://mballantyne.net/publications/icfp2024.pdf
Summary: "Primary sources and limits of the reproduction"
LastUpdated: 2026-12-13T20:58:00-05:00
WhatFor: "Locate the upstream contract behind the research question."
WhenToUse: "Before preparing independent reference fixtures."
---

# Reading notes for Hosted miniKanren optimization

[Hosted miniKanren catalogue](https://pkgs.racket-lang.org/package/hosted-minikanren)

The catalogue links to the hosted compiler, private/runtime.rkt and the compiler passes. It lists syntax-spec-v2 as a dependency. Its reported test issues are a reason to validate a pinned generator before recording observations.

[Compiled, Extensible, Multi-language DSLs](https://mballantyne.net/publications/icfp2024.pdf)

Section 5 describes an optimizer with information about unification. Groundness is the conservative local experiment. Other optimizations in the paper are independent research questions.

## Evidence from this checkout

At the join, the Boolean fact was false with one binding arm and true with two binding arms. See [the script](../scripts/01-probe.mjs) and [the recorded output](probe.txt). These notes summarize upstream sources. They do not redistribute them or establish results for an upstream test suite.
