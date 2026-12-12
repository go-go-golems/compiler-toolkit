---
Title: Composable IR definitions and lowering boundaries
Ticket: CTK-047
Status: complete
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T16:17:23.477676871-05:00
WhatFor: ""
WhenToUse: ""
---

# Composable IR definitions and lowering boundaries

Private definitions now have a checked handoff to standard serialization and legalization. Enumeration projection stays bound to its own module.

- [Implementation report](design-doc/02-closing-a-private-mid-definition-before-shared-consumption.md)
- [Design and analysis](design-doc/01-when-a-project-needs-its-own-ir-definition.md)
- [Diary](log/01-diary.md)
- [Tasks](tasks.md) and [changelog](changelog.md)

See the [CTK-046 audit](../CTK-046--mid-responsibility-and-dependency-audit/design-doc/02-how-much-of-compiler-toolkit-depends-on-mid.md) for the supporting evidence.
