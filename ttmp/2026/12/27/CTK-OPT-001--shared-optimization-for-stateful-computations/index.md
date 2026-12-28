---
Title: Shared optimization for stateful computations
Ticket: CTK-OPT-001
Status: complete
Topics:
    - frontend
    - backend
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Circuit compiler support for independent sample inputs and paired scheduling.
LastUpdated: 2026-12-27T23:01:46.190245369-05:00
WhatFor: ""
WhenToUse: ""
---

# Shared optimization for stateful computations

The study led to a circuit application change in bd8ab60 and ba1abe7. The application compiles paired or scalar steps and exposes a schedule for two runs with declared external effects. F12-NOISE-OPT uses the emitter and controls its own loops. The shared toolkit package is unchanged.

- [Implementation diary](log/02-circuit-implementation-diary.md)
- [Radio verification](scripts/03-radio.mjs) and [recorded observations](sources/radio.txt)
- [Circuit API and scheduling examples](../../../../../apps/circuit/README.md)

- [Intern guide](design-doc/01-how-a-compiler-can-schedule-independent-voices-and-vertices.md)
- [Host experiment](scripts/01-lanes.mjs) and [recorded results](sources/lanes.txt)
- [Teaching plan](sources/teaching-plan.txt) and [review](sources/review.txt)
- [Diary](log/01-diary.md), [tasks](tasks.md) and [changes](changelog.md)

[Both design guides on GitHub](https://gist.github.com/wesen/4879194d7aed7a40b923f8ddf81eaaea) (unlisted).

## Second edition

- [Generated program probe](scripts/02-trace.mjs) and [decoded trace](sources/trace.txt)
- Initial reviews by [developer](sources/01-ctk-r1-developer.txt), [engineer](sources/01-ctk-r1-engineer.txt) and [maintainer](sources/01-ctk-r1-maintainer.txt)
- Follow-ups by [developer](sources/01-ctk-r2-developer.txt), [engineer](sources/01-ctk-r2-engineer.txt) and [maintainer](sources/01-ctk-r2-maintainer.txt)
