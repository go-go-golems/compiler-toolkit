---
Title: From the logic engines textbook to compiled Prolog and Datalog
Ticket: CTK-LOGIC-001
Status: review
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://logic/README.md
      Note: The textbook and the compilers that belong to it
    - Path: repo://apps/prolog/README.md
      Note: What the Prolog experiment does, its limits and its times
    - Path: repo://apps/datalog/README.md
      Note: The two new stages
ExternalSources: []
Summary: The textbook Building Logic Engines becomes a workspace and the reference for the logic compilers here. Two stages for apps/datalog and a Prolog compiler to Mid try the steps that could have failed, and a design says in which order to build the rest.
LastUpdated: 2026-12-23T19:45:00-05:00
WhatFor: Finding the plan and the evidence behind logic/textbook, apps/prolog and the new stages of apps/datalog
WhenToUse: Before starting one of the steps that the design lists
---

# From the logic engines textbook to compiled Prolog and Datalog

Start with the [design](design-doc/01-compiled-logic-engines-on-mid.md). It says where each chapter goes, how clauses and rules become Mid, what the experiments showed, and what comes next.

- [Diary](log/01-diary.md): what was done, what failed, and what a reviewer should look at.
- [Tasks](tasks.md) and [changes](changelog.md).
- [scripts](scripts/): the Prolog programs on the RV32 emulator, Datalog as generated JavaScript, and more random Datalog programs.
- [sources](sources/): the output of the runs that the design cites.
