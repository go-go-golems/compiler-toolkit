---
Title: Diary
Ticket: CTK-037
Status: active
Topics:
    - gate
    - timing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-08T16:20:27.755350606-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## 1. The request (2026-12-08, about 21:15 UTC)

Verbatim:

> could we add sqlite support to log every job and its stats and all that? make a new docmgr ticket, design doc, then
> implement. then use that to get proper numbers and insights to the facts brought up in the design doc.

"The design doc" is CTK-036's (`compiler-toolkit-wt/timing-design`, `ttmp/2026/12/08/CTK-036--…/design-doc/01-timed-runs-that-answer-fast-analysis-design-and-implementation-guide.md`).
It came after an assessment in which I had read the server's saved state on uu with two ad-hoc scripts and found:
the state keeps each job's queue, start and end times, cores and per-item `ms`, but not CPU time, peak memory, or the
history of why a job waited (`blocked` is overwritten); and that jobs on uu waited 9,138 minutes in all for about
1,900 minutes of running, with the host's allotted cores at 9.9 of 12 during the long waits, while item timings suggest
the allotted cores are often not used.

Setup: worktree `compiler-toolkit-wt/gate-db`, branch `ctk-037/gate-db` from origin/main 9f3b7f5;
`docmgr ticket create --ticket CTK-037 …`, then `docmgr doc add` for the design doc and this diary.
