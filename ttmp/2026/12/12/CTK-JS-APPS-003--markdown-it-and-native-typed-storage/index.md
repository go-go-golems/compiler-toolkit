---
Title: Markdown-it and native typed storage
Ticket: CTK-JS-APPS-003
Status: complete
Topics:
    - testing
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Native Markdown-it and typed storage.
LastUpdated: 2026-12-12T23:37:00.663818862-05:00
WhatFor: Application coverage on the native JS runtime.
WhenToUse: Replaying the native workloads.
---

# Native Markdown-it and typed storage

The APPS-001 Markdown-it document must render the same HTML as Node. The entities dependency constructs two Uint16Array lookup tables from code units. The frontend hash implementation also needs Uint8Array, Uint32Array and DataView.

[Design and results](design-doc/01-markdown-it-and-native-typed-storage.md) · [Diary](log/01-diary.md) · [Tasks](tasks.md)
