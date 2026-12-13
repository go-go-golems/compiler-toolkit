---
Title: Run TypeScript transpilation natively
Ticket: CTK-JS-APPS-005
Status: complete
Topics:
    - testing
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Native TypeScript transpilation.
LastUpdated: 2026-12-13T00:17:12.993304494-05:00
WhatFor: Application coverage on the native JS runtime.
WhenToUse: Replaying the native workloads.
---

# Native TypeScript transpilation

Run the pinned 5.9.3 JavaScript compiler on the APPS-001 typed catalogue. Compare all emitted bytes and diagnostic codes with the existing Node oracle. Exclude file IO and project checking.

[Design and results](design-doc/01-run-typescript-transpilation-natively.md) · [Diary](log/01-diary.md) · [Tasks](tasks.md)
