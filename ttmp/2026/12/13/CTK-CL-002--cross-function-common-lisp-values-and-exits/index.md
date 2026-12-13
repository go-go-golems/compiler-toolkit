---
Title: Cross-function Common Lisp values and exits
Ticket: CTK-CL-002
Status: complete
Topics:
    - backend
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Lower Common Lisp multiple values, catch and cleanup across separate Mid functions.
LastUpdated: 2026-12-13T17:34:41.614502004-05:00
WhatFor: ""
WhenToUse: ""
---

# Cross-function Common Lisp values and exits

Implement milestone A of [the porting study](../CTK-CL-001--port-common-lisp-to-compiler-toolkit/design-doc/01-compiling-common-lisp-with-the-compiler-toolkit.md) in a private [workspace](../../../../../apps/common-lisp/). A bounded, typed input language isolates the question of how multiple values, dynamic binding and pending transfers interact across actual calls.

- [Technical design and implementation evidence](design-doc/01-a-common-lisp-calling-convention-for-values-and-transfers.md)
- [Diary](log/01-common-lisp-abi-implementation-diary.md)
- [Tasks](tasks.md)
- [Changelog](changelog.md)

## Result

The private workspace and host decoder are implemented in `07e98cd`. The [SBCL differential](sources/abi-output.txt) matched Mid, WebAssembly and native x86-64 on all 30 cases. [Workspace verification](../CTK-ROADMAP-001--composable-compilers-and-elixir/sources/language-second.txt) passed type-checking and 12 tests in each checks mode. See the report for the supported input domain, execution model and remaining object-lifetime work.

## ANSI validation

A follow-up [source audit](design-doc/01-a-common-lisp-calling-convention-for-values-and-transfers.md#ansi-control-tests) verified 24 independent typed translations against pinned Paul Dietz ANSI tests in SBCL. [Workspace replay](sources/ansi-replay.txt) now passes 36 cases in each checks mode. The audit tests the ABI. Common Lisp reader coverage remains future work.
