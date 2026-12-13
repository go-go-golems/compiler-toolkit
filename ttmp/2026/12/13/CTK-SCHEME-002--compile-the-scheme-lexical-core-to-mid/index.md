---
Title: Compile the Scheme lexical core to Mid
Ticket: CTK-SCHEME-002
Status: complete
Topics:
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Scheme source to Mid with a verified native and Wasm comparison against Guile.
LastUpdated: 2026-12-13T17:35:58.230941634-05:00
WhatFor: ""
WhenToUse: ""
---

# Compile the Scheme lexical core to Mid

The implemented workspace builds on [the research conclusions](../CTK-SCHEME-001--research-a-scheme-frontend-for-compiler-toolkit/design-doc/01-compiling-scheme-with-the-compiler-toolkit.md). Seven examples match Guile under Mid, WebAssembly and native x64 execution. The workspace tests passed in both checks modes.

- [Design and implementation](design-doc/01-scheme-lexical-core-and-runtime-lowering.md)
- [Diary](log/01-scheme-implementation-diary.md)
- [Tasks](tasks.md)
- [Changelog](changelog.md)
- [App](../../../../../apps/scheme/README.md)
- [Upstream R7RS coverage](design-doc/01-scheme-lexical-core-and-runtime-lowering.md#upstream-r7rs-coverage)
