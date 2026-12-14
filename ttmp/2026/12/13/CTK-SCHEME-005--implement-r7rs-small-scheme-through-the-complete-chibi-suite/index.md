---
Title: Implement R7RS-small Scheme through the complete Chibi suite
Ticket: CTK-SCHEME-005
Status: active
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/scheme/src/index.ts
      Note: Compiler API
    - Path: repo://apps/scheme/test/chibi/coverage.tsv
      Note: Reviewed event baseline
    - Path: repo://apps/scheme/test/chibi/r7rs-tests.scm
      Note: Unmodified pinned input
ExternalSources: []
Summary: "Compile every pinned Chibi assertion through CTK Scheme, with an independent oracle and no exclusions."
LastUpdated: 2026-12-13T19:25:39.707563156-05:00
WhatFor: ""
WhenToUse: ""
---

# Implement R7RS-small Scheme through the complete Chibi suite

## Overview

Build on [the measurement ticket](../CTK-SCHEME-004--run-the-complete-chibi-r7rs-suite-against-ctk-scheme/index.md). Deliver 1,240 matching events from the pinned program through CTK Scheme with no skipped, unsupported, failing or unobserved cases. Today 263 match, 10 fail, 964 receive compiler diagnostics and three exception observations remain unverifiable.

Start with the [intern guide](design-doc/01-from-the-chibi-baseline-to-full-scheme-execution.md), [tasks](tasks.md), [diary](log/01-scheme-conformance-diary.md) and [closure experiment](sources/trace.jsonl). The [section dashboard](../../../../../apps/scheme/test/chibi/README.md) tracks the current measurement. The endpoint is corpus conformance. Claims beyond it require separate language evidence.
