---
Title: 'Datalog: removing facts by height'
Ticket: CTK-DATALOG-004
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
Summary: 'D5 of the logic engines roadmap: removing a fact costs about what it changes, by following the lost rows and their heights.'
LastUpdated: 2026-12-24T19:05:20.684056612-05:00
WhatFor: Finding the documents of this ticket
WhenToUse: At the start of a review or of the implementation
---

# Datalog: removing facts by height

This ticket builds package D5 of the [roadmap](../../23/CTK-LOGIC-002--logic-engines-on-mid-roadmap/ROADMAP.md). When a fact is removed today, the database computes every group again that reads it. For one edge of a graph with 1,000 nodes and 2,000 edges that is 1.3 million matches, and the trial of this package needed 7,442.

**Status:** built in `apps/datalog`, tested and measured. One edge less in that graph takes 49 ms instead of 3.1 s (medians). A batch that removes half of all facts or more is slower than before, see §10 of the guide. The branch is not merged.

- [Guide](design-doc/01-datalog-removing-facts-by-height-design-and-implementation-guide.md)
- [Diary](log/01-diary.md)
- [Brief](sources/01-brief.md)
- [Tasks](tasks.md) and [changelog](changelog.md)
