---
Title: Shared optimization for stateful computations
Ticket: CTK-OPT-001
Status: active
Topics:
    - frontend
    - backend
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Design study for compiler scheduling and state ownership.
LastUpdated: 2026-12-27T21:58:55.939518808-05:00
WhatFor: ""
WhenToUse: ""
---

# Shared optimization for stateful computations

This ticket is an architecture study. It establishes how to distinguish shared inputs from private state and where to prove that voice or vertex work may run together. F12-NOISE-OPT in the separate F12-OS checkout is the application plan. No toolkit API changes are included.

- [Intern guide](design-doc/01-how-a-compiler-can-schedule-independent-voices-and-vertices.md)
- [Host experiment](scripts/01-lanes.mjs) and [recorded results](sources/lanes.txt)
- [Teaching plan](sources/teaching-plan.txt) and [review](sources/review.txt)
- [Diary](log/01-diary.md), [tasks](tasks.md) and [changes](changelog.md)

[Both design guides on GitHub](https://gist.github.com/wesen/4879194d7aed7a40b923f8ddf81eaaea) (unlisted).

## Second edition

- [Generated program probe](scripts/02-trace.mjs) and [decoded trace](sources/trace.txt)
- Initial reviews by [developer](sources/01-ctk-r1-developer.txt), [engineer](sources/01-ctk-r1-engineer.txt) and [maintainer](sources/01-ctk-r1-maintainer.txt)
- Follow-ups by [developer](sources/01-ctk-r2-developer.txt), [engineer](sources/01-ctk-r2-engineer.txt) and [maintainer](sources/01-ctk-r2-maintainer.txt)
