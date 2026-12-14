---
Title: Reduce native tail transfer overhead while preserving roots and bounded stack
Ticket: CTK-RUN-001
Status: active
Topics:
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T22:17:26.464848775-05:00
WhatFor: ""
WhenToUse: ""
---

# Reduce native tail transfer overhead while preserving roots and bounded stack

The [native transfer investigation](design-doc/01-eliminate-per-transfer-native-allocations-and-measure-the-remaining-entry-cost.md) follows the measured regression in [CTK-SCHEME-006](../CTK-SCHEME-006--specialize-known-scheme-calls-and-eliminate-redundant-closures/index.md). The compiler eliminated redundant closures and removed the global dispatcher. Runtime measurements now isolate substantial costs in the native implementation of proper tail calls.

The [diary](log/01-native-tail-transfer-investigation-diary.md) and [tasks](tasks.md) distinguish the completed diagnosis from the proposed runtime changes.
