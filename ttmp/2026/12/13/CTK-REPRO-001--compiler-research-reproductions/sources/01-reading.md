---
Title: "Reading notes for Compiler research reproductions"
Ticket: CTK-REPRO-001
Status: active
Topics: [tooling, testing]
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources:
    - https://docs.racket-lang.org/guide/languages.html
    - https://docs.racket-lang.org/turnstile/
Summary: "Primary sources and limits of the reproduction"
LastUpdated: 2026-12-13T20:58:00-05:00
WhatFor: "Locate the upstream contract behind the research question."
WhenToUse: "Before preparing independent reference fixtures."
---

# Reading notes for Compiler research reproductions

[Racket Guide, chapter 17](https://docs.racket-lang.org/guide/languages.html)

Racket language definition separates the starting reader from the syntax expander. This matters when deciding whether a project is reproducing a compiler technique or the production host language.

[Turnstile typed-language documentation](https://docs.racket-lang.org/turnstile/)

Use the repository’s actual observation corpus to evaluate the compiler, then add comparisons against independent source implementations for the new domains.

## Evidence from this checkout

The pinned table has 1,240 unique passing events from 1,106 enclosing forms. Six consecutive observations share form 1099. See [the script](../scripts/01-probe.mjs) and [the recorded output](probe.txt). These notes summarize upstream sources. They do not redistribute them or establish results for an upstream test suite.
