---
Title: Native cost attribution for trace-repl
Ticket: CTK-JS-028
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
LastUpdated: 2026-12-12T12:27:38.35223638-05:00
WhatFor: ""
WhenToUse: ""
---

# Native cost attribution for trace-repl

[Design and use](design-doc/01-join-native-call-costs-to-compiler-decisions.md) · [Diary](log/01-diary.md) · [Tasks](tasks.md)

Connect bytecode, compiler lowering, TurboFan feedback and executed x86-64 direct calls in a single trace-repl capture. The acceptance case is CTK-JS-027's React tag switch.
