---
Title: Exception-aware specialization in TJS
Ticket: CTK-JS-040
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T15:32:08.947266178-05:00
WhatFor: ""
WhenToUse: ""
---

# Exception-aware specialization in TJS

Validate local specialization of renderElement without replaying earlier effects. Design only. Recommended first experiment after CTK-046. No special treatment of renderer names in the compiler.

- [Design and analysis](design-doc/01-a-guarded-literal-switch-inside-a-function-with-handlers.md)
- [Diary](log/01-diary.md)
- [Tasks](tasks.md) and [changelog](changelog.md)

See the [CTK-046 audit](../CTK-046--mid-responsibility-and-dependency-audit/design-doc/02-how-much-of-compiler-toolkit-depends-on-mid.md) for the supporting evidence.
