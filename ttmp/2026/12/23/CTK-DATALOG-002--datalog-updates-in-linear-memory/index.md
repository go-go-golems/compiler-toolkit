---
Title: Datalog updates in linear memory
Ticket: CTK-DATALOG-002
Status: complete
Topics:
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/datalog/src/batch.ts
      Note: The recorder of batches for both databases
    - Path: repo://apps/datalog/src/linear.ts
      Note: The open database in linear memory
    - Path: repo://apps/datalog/src/mid.ts
      Note: D2
    - Path: repo://apps/datalog/src/plan.ts
      Note: D1
    - Path: repo://apps/datalog/test/linear.test.ts
      Note: Tests of D2
ExternalSources: []
Summary: 'D1 and D2 of the logic engines roadmap: updates that begin with the new rows, in the database and in linear memory.'
LastUpdated: 2026-12-24T19:05:13.85535954-05:00
WhatFor: Finding the documents of this ticket
WhenToUse: At the start of a review or of the implementation
---

# Datalog updates in linear memory

This ticket builds packages D1 and D2 of the [roadmap](../CTK-LOGIC-002--logic-engines-on-mid-roadmap/ROADMAP.md). D1 lets a rule begin with the new rows after an insertion. D2 lets a program that was compiled to Mid take batches of new facts.

**Status:** both packages are built, reviewed and merged into `ctk/logic-002`. A project report for the vault is drafted. The database in linear memory agrees with new databases on 1,000 random batches.

| One new edge, 1,000 nodes, about 690,000 paths | Before | After |
| --- | --: | --: |
| Database | 445 ms | 2.33 ms |
| Compiled program (before: everything again) | 110 ms | 0.16 ms |

These are medians from a laptop with other work running.

The price is a more expensive first evaluation for some programs. With two recursive goals the database took 43% to 107% longer in four runs. The guide's Sections 4, 6 and 18 have the numbers.

- [Design and implementation guide](design-doc/01-datalog-updates-in-linear-memory-design-and-implementation-guide.md): start here. Section 15 has the answers of the review, and Section 18 what the build changed.
- [Diary](log/01-diary.md): what was tried, what failed, and which measurements disagree.
- [Tasks](tasks.md) and [changelog](changelog.md)
- [Brief](sources/01-brief.md)
- [scripts](scripts/) and [sources](sources/): the experiments and their output. The guide's Section 16 connects them.
