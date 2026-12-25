---
Title: 'Prolog: built-in predicates, and clauses that change'
Ticket: CTK-PROLOG-003
Status: complete
Topics:
    - frontend
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: 'P5 and P6 of the logic engines roadmap: built-in predicates for terms, order, text and output, and clauses that a program adds and removes.'
LastUpdated: 2026-12-24T19:05:36.056813349-05:00
WhatFor: Finding the documents of this ticket
WhenToUse: At the start of a review or of the implementation
---

# Prolog: built-in predicates, and clauses that change

This ticket builds packages P5 and P6 of the [roadmap](../../23/CTK-LOGIC-002--logic-engines-on-mid-roadmap/ROADMAP.md). After it, ordinary Prolog programs run: they inspect and sort terms, write output, and change their own clauses. The two parts have their own guides and diaries.

**Status:** the design of part A is being written. Part B begins when CTK-PROLOG-002 is finished.

- [Brief for part A](sources/01-brief-builtins.md)
- Part B, clauses that change: [brief](sources/02-brief-clauses.md), [guide](design-doc/02-clauses-that-change-design-and-implementation-guide.md), [diary](log/02-diary-of-part-b.md)
- [Tasks](tasks.md) and [changelog](changelog.md)
