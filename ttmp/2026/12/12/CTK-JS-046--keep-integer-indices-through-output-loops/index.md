---
Title: Keep integer indices through output loops
Ticket: CTK-JS-046
Status: complete
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/12/CTK-JS-046--keep-integer-indices-through-output-loops/design-doc/02-keeping-an-integer-loop-index-across-javascript-array-accesses.md
      Note: Full report also published to go-go-parc
ExternalSources: []
Summary: Recover a checked integer loop counter for direct keyed access while preserving overflow and bailout semantics.
LastUpdated: 2026-12-12T20:41:04.349016944-05:00
WhatFor: Profile-guided numeric representation selection in the JS frontend.
WhenToUse: When investigating repeated tagging and numeric conversions on loop back edges.
---

# Keep integer indices through output loops

## Overview

Recover the exact integer counter in a checked TJS loop. The motivating site is `flushSubtree` in the React SSR profile from CTK-JS-044. Existing overflow and resume semantics must hold for every optimized program.

- [Design and evidence](design-doc/01-recover-checked-integer-induction-variables-in-tjs.md)
- [Detailed diary](log/01-diary.md)
- [Tasks](tasks.md) and [changelog](changelog.md)

[Detailed project report](design-doc/02-keeping-an-integer-loop-index-across-javascript-array-accesses.md) · [Measured native costs](sources/count.json)
