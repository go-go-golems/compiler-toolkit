---
Title: Bootstrap native whole-program x64 assembly
Ticket: CTK-JS-APPS-008
Status: complete
Topics:
    - testing
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Native CTK emitted whole-program x64 assembly. The ELF matched Node. A separate host experiment reduced file size by 18.6%.
LastUpdated: 2026-12-13T10:12:29.825866247-05:00
WhatFor: ""
WhenToUse: ""
---

# Bootstrap native whole-program x64 assembly

Extend the native compiler from whole-program Mid to x86-64 assembly for the APPS-007 script. Assemble, link and execute that output.

- [Design and implementation guide](design-doc/01-from-javascript-source-to-native-whole-program-assembly.md)
- [Diary](log/01-diary.md)
- [Tasks](tasks.md)
- [Technical report](design-doc/02-how-a-native-javascript-compiler-generated-the-code-for-its-own-runtime.md)
- [Native build and output](sources/result.json)
- [Machine code and register evidence](sources/direct.txt)
