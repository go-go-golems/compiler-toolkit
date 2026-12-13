---
Title: JavaScript pipeline inspection through native assembly
Ticket: CTK-WB-002
Status: active
Topics:
    - js
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T11:57:56.416098512-05:00
WhatFor: ""
WhenToUse: ""
---

# JavaScript pipeline inspection through native assembly

[Design](design-doc/01-importing-traces-and-compiling-js-to-native-assembly-in-the-browser.md) · [Diary](log/01-implementation-diary.md) · [Tasks](tasks.md) · [Prior probe](../CTK-WB-001--workbench-for-multiple-languages/sources/twice-rv32.html)

Use the same workbench to inspect live JavaScript and captured compiler runs. Track a function from source through bytecode, Ign, TJS, Mid optimization, selection and native assembly. See [the app guide](../../../../../apps/workbench/README.md) for operation.
