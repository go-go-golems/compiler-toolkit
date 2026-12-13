---
Title: Implementation diary
Ticket: CTK-GATE-CORE-001
Status: active
Topics:
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T17:37:49.503677274-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1 — Establish the worktree and contract

I created ctk-gate/core at 16fc40f, leaving the concurrent main checkout alone. This ticket covers input identity, planning and evidence assembly.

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

## Step 2 — Make the tree, work identity and evidence explicit

Commit b7aa710 captured the designs. Remarquee confirmed `OK: uploaded CTK-GATE-CORE-001 Gate Core and Evidence.pdf -> /ai/2026/12/13/CTK-GATE-CORE-001`. I used a failing gate run to separate existing drift from the new behavior before changing the implementation.

### Prompt context

See Step 1. The initial study asked how much cleanup should precede improvements.

### What I did

- Added regression cases for renames across workspaces and work keys with partially known inputs. Refreshed the stale baseline alone in c1a6ace using `npm run -s -w tools/gate plans:update` after inspecting Elixir dependencies.
- Changed the planner to use one captured tree. A private Git index materializes the content once for hosts that need it. Each upload stages privately, publishes by rename and waits for its siblings before local cleanup.
- Moved pure policy functions and record assembly out of stateful classes. Kept the scheduler in charge of mutations. Recorded explicit change lists and separated preview-only campaigns from runnable obligations.

### Why

An accurate progress count starts with an honest list of obligations. A partial fingerprint must retain what we know. An unconfigured campaign cannot supply a verdict.

### What worked

The first typecheck passed. The refreshed planner fixtures passed after the separate policy change for the Csmith preview. A moved file now affects both owners. The materialization test changes the live file after capturing the snapshot.

### What didn't work

- `git diff --cached --check` initially flagged `new blank line at EOF.` I trimmed generated files before b7aa710. A `python3 -` edit script failed with `SyntaxError: unexpected character after line continuation character`. I corrected the quoting and reran it.
- `npm run -s gate -- test --base 16fc40f --here --suites test/tools/gate` on 7758a8312827dac2 took 1:17. 26/29 passed. The rename case reported `Expected values to be strictly deep-equal:`, partial keys reported `Expected values to be strictly equal:` and the fixture reported `the plans differ from fixtures/plans.json in 27 places:`.
- `npm run -s gate -- test --base 16fc40f --here --suites typecheck/tools/gate,test/tools/gate` on ecc6c186458a10a2 took 1:45. 27/30 passed. remote, toy and verdict ended with `could not be run: lost (3 attempts)`. Jobs 480977-j2, j4 and j5 all had stopped=true. j5 had a stop file recording SIGTERM. A separate lookup `rg -n 'stop|orphan' hostd.ts` from tools/gate returned `No such file or directory (os error 2)`. The file is under src/.

### What I learned

Hostd.start scans the host job directory. Remote.hello stops every job the scheduler does not recognize. A second local request can therefore kill the first. The stop files show interruption but do not identify the sender.

### What was tricky to build

A permanent executor must recover jobs across reconnects. An independent local executor must start fresh. I made this choice explicit in startHere and checked hello membership and owner-file behavior with a synthetic foreign job.

### What warrants a second pair of eyes

Review the directory race on publication and the assumptions about ordinary Git checkouts. A concurrent older local client still runs its original takeover logic.

### What should be done in the future

Verify both architectures through the shared service. Leave service deployment to the operator.

### Code review instructions

Start in cache.ts and select.ts, then follow submitPlanned to upload. Read policy.ts and evidence.ts beside their scheduler and Remote callers. Compare plans.json with c1a6ace.

### Technical details

The published identifier remains the first 16 hex characters. Git receives the full hash. The local executor runs in the checkout. All test requests in this step used the gate's in-process scheduler.

The rerun on 217699f5f94da82a passed in 2:00 with 283 checks passed, 5 skipped and typecheck green. The diary changed the checkout hash during execution. The first job 495110-j2 still had stopped=true. Skipping recovery protects others from us but a different recovering executor can still discover our jobs. I therefore also separated the local job directory and threaded that path through records and log display. The next combined gate run verifies the directory change.
