---
Title: Implementation diary
Ticket: CTK-GATE-FEEDBACK-001
Status: active
Topics:
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T17:37:50.658135528-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1 — Establish the worktree and contract

I created ctk-gate/core at 16fc40f, leaving the concurrent main checkout alone. This ticket covers live observations and durable submitted judgment, consuming the core ticket.

### Prompt context

User request verbatim

> ok, make a worktree and then a first ticket for the upfront refactoring, and one for the improvements + refactoring, using docmgr. Then Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
>
> (document is detailed, and for each ticket there's one, the design itself has no needs for backwards compatibility, and the goal is simple elegant effective composable around a sound core).
>
> Then, implement, and commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

### What I did and why

Reviewed planner, temporary Git index, host publication, scheduler, driver, client and SQLite contracts. Reused existing gate policy, simulator and runner. I wrote the design before implementation. The existing package suite already covers this domain.

### What worked

`npm install --no-audit --no-fund` added 32 packages. A temporary GIT_INDEX_FILE with git read-tree HEAD and git checkout-index --prefix into /tmp reproduced tools/gate/cache.ts as checked by cmp. No submodules or .gitattributes files were listed. The comparison of four historical runs is in the feedback guide.

### What didn't work

- `docmgr ticket create-ticket --ticket CTK-GATE-CORE-001 --title 'Gate core and evidence' --topics testing` failed with `read-only file system` in the sibling checkout. Approved worktree writes succeeded.
- `git archive --format=tar HEAD tools/gate/cache.ts | tar -tf - | tail -1` from tools/gate returned `fatal: pathspec 'tools/gate/cache.ts' did not match any files`. From the root it printed the file. I chose checkout-index to avoid archive exclusions.

### What I learned and what was tricky

The dashboard already calls judgeRequest. The normal local path goes through Remote and Hostd. Tests for a different local driver would miss it.

### What warrants a second pair of eyes

Keep physical execution, accepted outcomes and submitted expectations distinct. Preserve sharing and cancellation semantics.

### Future work and review instructions

Follow the design guide and the next diary entry. No production service restart is planned.

### Technical details

Baseline 16fc40f75c002d84eb2901f195025ba6cf40f6ba. Branch ctk-gate/core. Agent test and checkpoint events only.
