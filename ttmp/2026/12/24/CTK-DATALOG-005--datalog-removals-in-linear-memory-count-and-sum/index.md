---
Title: 'Datalog: removals in linear memory, count and sum'
Ticket: CTK-DATALOG-005
Status: complete
Topics:
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: 'D6 and D7 of the logic engines roadmap: the database in linear memory can remove facts, and both databases can count and add up.'
LastUpdated: 2026-12-24T19:05:24.358155051-05:00
WhatFor: ""
WhenToUse: ""
---

# Datalog: removals in linear memory, count and sum

This ticket builds packages D6 and D7 of the [roadmap](../../23/CTK-LOGIC-002--logic-engines-on-mid-roadmap/ROADMAP.md), the Datalog half of phase 4. Before it, the database in linear memory could only take new facts, and no Datalog rule could count.

**Status:** both parts are finished on `ctk/datalog-005`. The branch waits for the pull request of phases 2 and 3.

- [Guide for part A](design-doc/01-datalog-removals-in-linear-memory-design-and-implementation-guide.md)
- [Guide for part B](design-doc/02-datalog-count-and-sum-design-and-implementation-guide.md)
- [Diary](log/01-diary.md)
- [Brief](sources/01-brief.md)
- [Tasks](tasks.md) and [changelog](changelog.md)
