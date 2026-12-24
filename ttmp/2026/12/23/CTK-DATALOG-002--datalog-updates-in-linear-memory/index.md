---
Title: Datalog updates in linear memory
Ticket: CTK-DATALOG-002
Status: active
Topics:
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/datalog/src/mid.ts
      Note: D2
    - Path: repo://apps/datalog/src/plan.ts
      Note: D1
ExternalSources: []
Summary: 'D1 and D2 of the logic engines roadmap: updates that cost what they add, in the database and in linear memory.'
LastUpdated: 2026-12-23T23:50:43.456524752-05:00
WhatFor: 'Finding the documents of this ticket'
WhenToUse: 'At the start of a review or of the implementation'
---

# Datalog updates in linear memory

This ticket builds packages D1 and D2 of the [roadmap](../CTK-LOGIC-002--logic-engines-on-mid-roadmap/ROADMAP.md). D1 lets a rule begin with the new rows after an insertion. D2 lets a program that was compiled to Mid take batches of new facts.

**Status:** the design is written and waits for a review. No source code has changed. A prototype in `scripts/` agrees with the existing database on 1,000 random batches.

| One new edge, 1,000 nodes, 671,577 paths | Time |
| --- | --: |
| Database today | 423 ms |
| Database with D1 | 1.47 ms |
| Compiled program today, everything again | 95 ms |
| Compiled program with D1 and D2, prototype | about 0.25 ms |

The price is a more expensive first evaluation for some programs. The guide's Sections 4 and 6 have the numbers.

- [Design and implementation guide](design-doc/01-datalog-updates-in-linear-memory-design-and-implementation-guide.md): start here. Section 15 has the questions for the review.
- [Diary](log/01-diary.md): what was tried, what failed, and which measurements disagree.
- [Tasks](tasks.md) and [changelog](changelog.md)
- [Brief](sources/01-brief.md)
- [scripts](scripts/) and [sources](sources/): the experiments and their output. The guide's Section 16 connects them.
