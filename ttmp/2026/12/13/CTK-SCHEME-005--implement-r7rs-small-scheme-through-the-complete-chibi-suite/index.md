---
Title: Implement R7RS-small Scheme through the complete Chibi suite
Ticket: CTK-SCHEME-005
Status: complete
Topics:
    - tooling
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
Summary: Compile every pinned Chibi assertion through CTK Scheme, with an independent oracle and no exclusions.
LastUpdated: 2026-12-13T20:40:32.394487648-05:00
WhatFor: ""
WhenToUse: ""
---

# Implement R7RS-small Scheme through the complete Chibi suite

## Overview

Build on [the measurement ticket](../CTK-SCHEME-004--run-the-complete-chibi-r7rs-suite-against-ctk-scheme/index.md). Deliver 1,240 matching events from the pinned program through CTK Scheme with no skipped, unsupported, failing or unobserved cases. The initial run matched 263, failed 10, rejected 964 and left three exception observations unverifiable.

## Result

The implementation through b6111f6 matches **1,240 of 1,240** observations in isolation and in one original-source Mid program. [Both checks modes](sources/full.txt) ran 74 tests each and typechecking passed. The [reference rebuild and SICP comparison](sources/reference.txt) passed. All 55 selected SICP programs agree with Guile on Mid, Wasm and native x64. The [remote checkpoint](sources/r5568.txt) passed all 21 items, including 74 cases per mode on both x64 and AArch64.

The [project report](https://github.com/go-go-golems/go-go-parc/blob/8517868/Projects/2026/12/13/PROJECT%20REPORT%20-%20CTK-SCHEME-005%20-%20Compiling%20all%201%2C240%20Chibi%20observations%20as%20one%20Scheme%20program.md) covers continuation conversion, dispatch, numeric representation, host services and the evidence. The [workspace README](../../../../../apps/scheme/README.md) records limits on evaluation, libraries and execution targets. The [upload receipt](sources/upload.txt) covers the original implementation guide.


Start with the [intern guide](design-doc/01-from-the-chibi-baseline-to-full-scheme-execution.md), [tasks](tasks.md), [diary](log/01-scheme-conformance-diary.md) and [closure experiment](sources/trace.jsonl). The [section dashboard](../../../../../apps/scheme/test/chibi/README.md) tracks the current measurement. The endpoint is corpus conformance. Claims beyond it require separate language evidence.
