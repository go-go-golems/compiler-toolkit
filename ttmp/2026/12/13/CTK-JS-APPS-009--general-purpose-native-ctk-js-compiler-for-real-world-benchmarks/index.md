---
Title: General purpose native CTK JS compiler for real world benchmarks
Ticket: CTK-JS-APPS-009
Status: active
Topics:
    - testing
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T10:15:16.599187818-05:00
WhatFor: ""
WhenToUse: ""
---

# General purpose native CTK JS compiler for real world benchmarks

Build CTK's JS compiler once. Feed previously unseen JavaScript to the native process, link its assembly and compare output with Node.

- [Design and implementation guide](design-doc/01-compiling-unseen-javascript-with-one-native-ctk-executable.md)
- [Diary](log/01-diary.md)
- [Missing features and verification checklist](design-doc/02-native-compiler-missing-features-and-verification-checklist.md)
- [Project report](design-doc/03-compiling-unseen-javascript-with-a-native-ctk-compiler.md)

## Outcome

One untrained compiler matched Node on ten registered programs, Mustache, Preact SSR, Markdown-it and an independent Unicode probe. The TypeScript package remains open after source emission, before linking. See design-doc/03 for interpretation and design-doc/02 for outstanding implementation work.
