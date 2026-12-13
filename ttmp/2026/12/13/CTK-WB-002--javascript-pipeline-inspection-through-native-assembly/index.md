---
Title: JavaScript pipeline inspection through native assembly
Ticket: CTK-WB-002
Status: complete
Topics:
    - js
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T12:55:42.116092715-05:00
WhatFor: ""
WhenToUse: ""
---

# JavaScript pipeline inspection through native assembly

[**Continue here · Claude Code handoff**](reference/01-workbench-handoff-for-claude-code.md) · [Design](design-doc/01-importing-traces-and-compiling-js-to-native-assembly-in-the-browser.md) · [Diary](log/01-implementation-diary.md) · [Tasks](tasks.md) · [Prior probe](../CTK-WB-001--workbench-for-multiple-languages/sources/twice-rv32.html)

Use the same workbench to inspect live JavaScript and captured compiler runs. Track a function from source through bytecode, Ign, TJS, Mid optimization, selection and native assembly. See [the app guide](../../../../../apps/workbench/README.md) for operation.

## Guided examples

[Example index](../../../../../apps/workbench/projects/js/README.md) · [Guide screenshot](sources/guide.png) · [Annotated RV32 screenshot](sources/listing.png)

Open the standalone JS workbench, select a project and follow **Guide**. Start with Twice for a single expression, Euclid’s loop for a back edge, the postfix calculator for a second interpreter, or the ledger for linked closures. The 18 single-file projects support native inspection. The two module projects use Ign.
