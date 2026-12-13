---
Title: Bootstrap the native CTK JS compiler through assembly
Ticket: CTK-JS-APPS-006
Status: active
Topics:
    - testing
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Native compiler experiment with a working integer export and the remaining whole-program requirements."
LastUpdated: 2026-12-13T00:28:39.035401775-05:00
WhatFor: ""
WhenToUse: ""
---

# Bootstrap the native CTK JS compiler through assembly

The native compiler produced x86-64 assembly for `twice`. Its linked export returned 42 for 21. The full program including the caller reached TJS. The open work begins with exact wide integers and runtime image construction. See the report for the process boundaries, peak RSS and reproduction commands.

- [Design and results](design-doc/01-native-compiler-bootstrap.md)
- [Working diary](log/01-diary.md)
- [Tasks](tasks.md)
