---
Title: Cross-function Common Lisp values and exits
Ticket: CTK-CL-002
Status: active
Topics:
    - backend
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Lower Common Lisp multiple values, catch and cleanup across separate Mid functions."
LastUpdated: 2026-12-13T17:25:05.203453133-05:00
WhatFor: ""
WhenToUse: ""
---

# Cross-function Common Lisp values and exits

Implement milestone A of [the porting study](../../CTK-CL-001--port-common-lisp-to-compiler-toolkit/design-doc/01-compiling-common-lisp-with-the-compiler-toolkit.md) in a private [workspace](../../../../../apps/common-lisp/). A bounded, typed input language isolates the question of how multiple values, dynamic binding and pending transfers interact across actual calls.

- [Technical design and implementation evidence](design-doc/01-a-common-lisp-calling-convention-for-values-and-transfers.md)
- [Diary](log/01-common-lisp-abi-implementation-diary.md)
- [Tasks](tasks.md)
- [Changelog](changelog.md)
