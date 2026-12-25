---
Title: Datalog negation and best values
Ticket: CTK-DATALOG-003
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
Summary: 'D3 and D4 of the logic engines roadmap: negated goals, and relations that keep the smallest or largest value for each key.'
LastUpdated: 2026-12-24T19:05:17.11431046-05:00
WhatFor: Finding the documents of this ticket
WhenToUse: At the start of a review or of the implementation
---

# Datalog negation and best values

This ticket builds packages D3 and D4 of the [roadmap](../../23/CTK-LOGIC-002--logic-engines-on-mid-roadmap/ROADMAP.md). D3 adds negated goals, `alone(X) :- node(X), not reach(X).` D4 adds relations that keep one value for each key, `dist(Y, min(C + W)) :- dist(X, C), edge(X, Y, W).` Both have to work in the database, in linear memory, in updates and with questions.

**Status:** both packages are built in `apps/datalog`, and `apps/sqlite` refuses them. The code is reviewed. Programs that use neither are faster than before (Section 17 of the guide). The prototype of the design step is still in `scripts/prototype/`.

- [Design and implementation guide](design-doc/01-datalog-negation-and-best-values-design-and-implementation-guide.md): start here. Section 9 has the restart of a group, Section 10 better values, Section 6 the check for programs that never end.
- [Diary](log/01-diary.md): what was tried and what failed, among it three mistakes that random programs did not find at first.
- [Tasks](tasks.md) and [changelog](changelog.md)
- [Brief](sources/01-brief.md)
- [scripts](scripts/) and [sources](sources/): the experiments and their output. The guide's Section 23 connects them.
