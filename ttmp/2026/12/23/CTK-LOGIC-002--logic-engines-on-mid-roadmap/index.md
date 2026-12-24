---
Title: Logic engines on Mid roadmap
Ticket: CTK-LOGIC-002
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Parent ticket for finishing apps/datalog and apps/prolog: 17 work packages in five phases."
LastUpdated: 2026-12-23T23:45:00-05:00
WhatFor: "Finding the plan, the state and the evidence for every logic engine package"
WhenToUse: "Before starting, briefing or reviewing any work on apps/datalog or apps/prolog"
---

# Logic engines on Mid roadmap

Parent ticket for finishing the two logic engines of this repository, `apps/datalog` and `apps/prolog`. It holds the plan. The code is written in child tickets.

| Read | For |
| --- | --- |
| [Roadmap](ROADMAP.md) | Phases, dependencies, child tickets, exit criteria, open decisions |
| [Work packages](reference/01-work-packages.md) | D1–D7 and P1–P10: what to build, traps, evidence, when it is done |
| [Implementation guide](sources/01-logic-engines-on-mid-implementation-guide.md) | How the engines work and how to build each part. Imported unchanged |
| [Experiments](reference/02-experiments.md) | What the guide's author tried, what we have of it, and how to use it |
| [Tasks](tasks.md) · [Diary](log/01-roadmap-diary.md) · [Changelog](changelog.md) | State and history |

Earlier work: [CTK-LOGIC-001](../CTK-LOGIC-001--from-the-logic-engines-textbook-to-compiled-prolog-and-datalog/index.md) (the textbook, the Prolog experiment and the Mid stage, merged as #137) and [CTK-DATALOG-001](../../14/CTK-DATALOG-001--incremental-datalog/index.md) (the incremental database).

**State on 2026-12-24:** phase 1 is built, reviewed and merged on the branch `ctk/logic-002` ([results](ROADMAP.md#results-of-phase-1)): [CTK-DATALOG-002](../CTK-DATALOG-002--datalog-updates-in-linear-memory/index.md) with D1 and D2, and [CTK-PROLOG-001](../CTK-PROLOG-001--prolog-from-text-with-call-n-on-every-engine/index.md) with P1, P2 and P3. Its pull request is the next step, then phase 2. The guide author's trials have arrived: [patches and README](sources/trials/README.md).
