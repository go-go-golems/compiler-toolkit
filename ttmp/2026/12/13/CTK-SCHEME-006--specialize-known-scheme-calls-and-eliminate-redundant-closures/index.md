---
Title: Specialize known Scheme calls and eliminate redundant closures
Ticket: CTK-SCHEME-006
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T21:00:43.007375788-05:00
WhatFor: ""
WhenToUse: ""
---

# Specialize known Scheme calls and eliminate redundant closures

## Overview

Measure how much dispatch and allocation can be removed from Scheme applications. Start at the [design](design-doc/01-direct-scheme-calls-tail-transfers-and-closure-identity.md), [implementation diary](log/01-procedure-specialization-diary.md) and [SICP baseline](sources/baseline.jsonl). The inherited behavior is documented in [CTK-SCHEME-005](../CTK-SCHEME-005--implement-r7rs-small-scheme-through-the-complete-chibi-suite/index.md).
