---
Title: Keep integer indices through output loops
Ticket: CTK-JS-046
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Recover a checked integer loop counter for direct keyed access while preserving overflow and bailout semantics.
LastUpdated: 2026-12-12T20:24:52.592398347-05:00
WhatFor: Profile-guided numeric representation selection in the JS frontend.
WhenToUse: When investigating repeated tagging and numeric conversions on loop back edges.
---

# Keep integer indices through output loops

## Overview

Recover the exact integer counter in a checked TJS loop. The motivating site is `flushSubtree` in the React SSR profile from CTK-JS-044. Existing overflow and resume semantics must hold for every optimized program.

- [Design and evidence](design-doc/01-recover-checked-integer-induction-variables-in-tjs.md)
- [Detailed diary](log/01-diary.md)
- [Tasks](tasks.md) and [changelog](changelog.md)
