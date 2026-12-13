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

## Step 3 — Check the manifest reads and publish to both hosts

Core implementation 443fffb was followed by feedback implementation 6c1ead1, including the final local log path. A final source review found that rootReach still read package manifests from disk during a snapshot plan. Commit 434c541 passes the captured tree to that lookup, removes implicit worktree recapture from treeOf and tests an edit after capture.

### Prompt context

See Step 1. This is the last core review before the shared checkpoint.

### What I did

I inspected both versions of the checkpoint plan and used the ticket override in CTK-GATE-FEEDBACK-001. The ordinary plan contains only x64. The override expands exactly the same two suites to x64 and arm64. The command was `npm run -s gate -- checkpoint --base 16fc40f --suites test/tools/gate,typecheck/tools/gate`.

### Why

The new upload path needs real host publication as well as a temporary checkout test. The command targets the suites that the change reaches. No compiler or application workspace changed.

### What worked

Both hosts accepted f1caa7170257d3bc. The client reported 20.7 seconds to bling and 26.0 seconds to uu. Request r5275 listed 60 items after listing on uu took 0.5 seconds. The server reported gate code 45541a11bc1f and the submitted tree dc71a4bd8cc6. These measurements include local preparation on the first transfer. They do not isolate network throughput.

### What didn't work

The earlier folder name here-jobs matched the temporary-session prefix in a cleanup assertion. The exact test failures are in the feedback diary. A `git diff --check` during diary editing flagged `new blank line at EOF.` I removed the extra line before committing.

### What I learned

The manifest data can use Git directly. Ignore-rule analysis also needs the untracked paths on disk. The config loader and workspace discovery still inspect the checkout. Keep those stable while planning. The immutable publication guarantee concerns the transferred files.

### What was tricky to build

Evidence and log locations must agree. Remote passes a job directory lookup to demandRecords and uses it for log parts too. Persistent local job directories now live under `gated/local-jobs` and service jobs under `gated/jobs`.

### What warrants a second pair of eyes

Two simultaneous publishers of the same tree were not forced in the remote experiment. The service continues running the installed scheduler. The new work-key format means previous keys will not be reusable as new proofs.

### What should be done in the future

After service deployment, check the initial reuse rate and job count. No legacy work-key translation was added.

### Code review instructions

Review 434c541 with the root manifest test. Compare the two publication receipts and follow the matching job timing query in the feedback ticket.

### Technical details

`docmgr doctor` passed on both tickets after the source links were added. The final gate result is recorded below.

## Step 4 — Repair the regression fixture and check the replacement

The first shared checkpoint exposed a mistake in the new test. Commit f398523 fixes the input document and consolidates the cache imports in plan.ts. The tested implementation of rootReach is unchanged.

### Prompt context

See Step 1. This step covers the manifest regression and final verification for both tickets.

### What I did

I checked `npm run -s gate -- status r5275` and `npm run -s gate -- log r5275 test/tools/gate@arm64 --tail 2500`. Replaced the invalid live package document with a valid package whose name changes but whose workspace glob stays fixed. Submitted `npm run -s gate -- checkpoint --base 16fc40f --suites test/tools/gate,typecheck/tools/gate` again. The scheduler superseded r5275 with r5281 after 254.398 seconds.

### Why

The test needs two distinct manifest states. A changed package name would cause live packageJsonReach to select everything. The captured manifest is the original, so the expected directory list stays empty. Separate workspace discovery can still parse the changed document.

### What worked

`npm run -s gate -- status r5281` showed all 30 ARM outcomes with no failures. Both x64 jobs from r5275 were still queued and were cancelled by supersession.

### What didn't work

The original checkpoint command on f1caa7170257d3bc reported `checks-off/test/roots.test.ts: fail: .gitignore: a line that hides an untracked file a workspace reads selects that workspace, and only then: Unexpected token 'c', "changed af"... is not valid JSON`. Only the ARM tests ran before supersession. The fixture wrote `changed after capture`, which the subsequent readWorkspaces call correctly rejected.

### What I learned

A valid rename is a better discriminator than a syntax error in an independent reader. The check now isolates one source of change.

### What was tricky to build

A long queue left the x64 side unresolved. At 6 minutes `explain r5281` predicted cores free in 3.1 minutes. At 9.5 minutes the blocking jobs were past their estimates. The overall remaining time reached about 2 hours 15 minutes at 14:03.

### What warrants a second pair of eyes

The tree for r5281 is 94eacaab398633f5. At submission the code was committed and only ticket metadata, diaries and SQL were uncommitted. The local architecture override was loaded.

### What should be done in the future

Run the ordinary test event first on every corrected fixture before replacing a checkpoint. I ran `npm run -s gate -- test --base 16fc40f` after the replacement had already started.

### Code review instructions

Compare 434c541 and f398523. Read the final timing query alongside the test counts. The job set comes from each request's recorded associations.

### Technical details

The two host transfers for r5281 took 24.9 and 30.7 seconds. Suite listing took 0.7 seconds. Those precede the scheduler's request clock.

### Final verification

Both verdicts passed under config 9ed7ae76821b on uu and bling. Checkpoint r5281 took 18:53 for 60 items. Test r5444 on 5bb2a5dd3721fd15 took 2:17, shared 30 items and used 30 prior proofs. Each architecture reported 285 passes and 5 skips, with a successful typecheck. The checkpoint selection included every suite the plan reached. These are Gate workspace checks. No compiler behavior or speed changed by design and no benchmark was submitted.

The branch's last implementation commit was f398523. The working tree differences printed by the client were ticket files only. I removed the local link with `npm run -s gate -- unlink`, kept the ticket source, and checked task wv1e. The source links and diaries are in the closing documentation commit. No server restart, deployment, push or merge.
