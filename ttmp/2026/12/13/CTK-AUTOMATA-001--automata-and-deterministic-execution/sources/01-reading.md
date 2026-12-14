---
Title: "Reading notes for Automata and deterministic execution"
Ticket: CTK-AUTOMATA-001
Status: active
Topics: [tooling, testing]
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources:
    - https://docs.racket-lang.org/automata/index.html
    - https://pkgs.racket-lang.org/package/automata-lib
Summary: "Primary sources and limits of the reproduction"
LastUpdated: 2026-12-13T20:58:00-05:00
WhatFor: "Locate the upstream contract behind the research question."
WhenToUse: "Before preparing independent reference fixtures."
---

# Reading notes for Automata and deterministic execution

[Automata manual](https://docs.racket-lang.org/automata/index.html)

Sections 1 and 5 provide the full-stream acceptance operation and the regular expression constructors. Literal patterns are sufficient for the suffix experiment.

[Racket automata library package](https://pkgs.racket-lang.org/package/automata-lib)

Use only whole-word matching and save both negative and positive fixtures. Host pattern bindings would extend the input model.

## Evidence from this checkout

Exchanging transition labels preserved reverse postorder [0,1,2] but reversed the answers for ab and ba. See [the script](../scripts/01-probe.mjs) and [the recorded output](probe.txt). These notes summarize upstream sources. They do not redistribute them or establish results for an upstream test suite.
