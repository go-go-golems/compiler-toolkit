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

## Step 2 — Show useful work in flight and preserve the submitted decision

The first implementation of the live status view made a visible difference during its own verification. On tree 38b57aecd95bc692 at 1:00, only one of 30 items had an outcome. The job still running had reported 27 items. We would previously have shown just the one outcome. This demonstrates visibility, without claiming a speedup.

### Prompt context

See Step 1. The designs landed in b7aa710. Remarquee confirmed `OK: uploaded CTK-GATE-FEEDBACK-001 Gate Progress and Judgment.pdf -> /ai/2026/12/13/CTK-GATE-FEEDBACK-001`. The foundation is 443fffb.

### What I did

- Joined awaiting items to current jobs and line membership in evidence.ts. The key for a report is job plus item. The key for a warning is request plus demand position.
- Called the existing demand judge only after settlement. Cached the first reason against the demand object. The wait client checks on attach and its normal minute tick. Status can repeat the warning on demand. It no longer fetches full records to label allowed failures on active Remote requests.
- Added schema 5 and the judgments table. The optional writer guards the evaluation. The dashboard uses the same submitted-only evaluator. The live CLI still owns explicit reassessment against a checkout.
- Exercised duplicate delivery, shared subsets, count-based known failures, cancellation, diagnostics, an existing schema 4 file and an absent submitted rule. Recorded the join in docs/db.md. Kept both architectures in a ticket-local override because the ordinary suite definitions address x64 only.

### Why

A raw failure may be allowed. A line may be rejected at the end of an enforced job. Neither is sufficient on its own to report a request failure. The test for known failures stores both a raw fail and a submitted pass.

### What worked

Typechecking and the fake executor tests passed. Both hosts were online when I ran `npm run -s gate -- hosts`. With the ticket link present, `npm run -s gate -- plan checkpoint --base 16fc40f` selected four required demands. Without it the plan selected two.

### What didn't work

`npm run -s gate -- test --base 16fc40f --here --suites typecheck/tools/gate,test/tools/gate` on 38b57aecd95bc692 failed in 1:32. The runner reported 280 passed, 3 failed, 5 skipped. Two toy cases returned `ENOENT: no such file or directory, scandir` at `here-host/gated/jobs` and `campaign-host/gated/jobs`. The busy-dashboard case reported `AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:` with an extra `here-jobs`. The prefix matched temporary session state. Renamed the persistent folder to `local-jobs` and updated the two path assertions. The cleanup assertion remains intact.

### What I learned

The real run revealed both the feedback gap and the importance of separating persistent logs from temporary control state. The one-minute line had the grammatical error `1 jobs running`, corrected in the next run.

### What was tricky to build

A terminal report can come from reused evidence without a new job. The driver invokes the same submitted evaluator on the assembled records. No new SQL interpretation of runner rules or second progress stream is needed.

### What warrants a second pair of eyes

The server now does some synchronous judging. Review its cost on large requests after deployment. Status still includes the scheduler's existing failures list. The extra progress payload consists of counts, family keys for allowed failures and settled findings.

### What should be done in the future

Operators can deploy the new service during a planned restart and compare the two verdicts with the documented query. No live database was upgraded in this implementation.

### Code review instructions

Follow src/remote.ts status and onReport, src/evidence.ts progressOf, src/cli.ts waitFor and src/db.ts Recorder.judgment. Review test/db.test.ts alongside the SQL join and test/cli.test.ts for duplicate suppression.

### Technical details

`gate/80-gate-architectures.ts` extends the existing test and typecheck entries with arm64 for the checkpoint. Its symlink is worktree-local. Both here and remote tests run through Gate. The shared server continues to use the installed version until an operator deploys the change.

Rechecked with the same local command on 386acc93aa60081f. All 30 items passed in 1:16. The suite reported 285 passed, 5 skipped. At 1:00 the client recorded one outcome and 27 provisional reports again.
