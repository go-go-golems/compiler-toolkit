---
Title: Compile SICP procedures and symbolic data
Ticket: CTK-SCHEME-003
Status: complete
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Extend the lexical Scheme frontend to compile programs from all five chapters of SICP.
LastUpdated: 2026-12-13T20:48:20.344280966-05:00
WhatFor: ""
WhenToUse: ""
---

# Compile SICP procedures and symbolic data

Extend the [lexical compiler](../CTK-SCHEME-002--compile-the-scheme-lexical-core-to-mid/index.md) with Scheme data and numerical methods for [the SICP corpus](../CTK-SICP-001--compile-the-mit-press-sicp-programs-with-ctk-scheme/index.md). See the [design](design-doc/01-compiling-numerical-and-symbolic-scheme-programs-to-mid.md), [diary](log/01-implementation-diary.md), [tasks](tasks.md) and [change history](changelog.md).

## Implementation evidence

Read the [technical report](analysis/01-compiling-scheme-procedures-and-symbolic-instructions-for-sicp.md) for the two compilation stages, representation choices and measured coverage. Start with [the Scheme examples](../../../../../apps/scheme/README.md) to reproduce the compiler run. The [local gate](sources/engines.txt) checked 47 cases per mode on x86-64. The companion [corpus receipts](../CTK-SICP-001--compile-the-mit-press-sicp-programs-with-ctk-scheme/sources/compiler.jsonl) record 55 independent comparisons.
