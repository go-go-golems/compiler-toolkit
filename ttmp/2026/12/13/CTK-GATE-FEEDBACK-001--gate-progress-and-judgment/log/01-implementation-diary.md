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

## Step 3 — Observe the shared checkpoint

The service ran its installed version. Its old progress line provided a useful comparison with the new local implementation. At 1:00 it showed one outcome in 60. A separate database sample shortly afterwards showed 17 reports from j5277 alone, while j5279 had finished. The samples were taken at different times and cannot be subtracted as though simultaneous.

### Prompt context

See Step 1. Commit 6c1ead1 contains the feedback changes. Commit 434c541 finishes the manifest review.

### What I did

Linked `gate/80-gate-architectures.ts` with `npm run -s gate -- link` and its parent folder. Submitted `npm run -s gate -- checkpoint --base 16fc40f --suites test/tools/gate,typecheck/tools/gate`. Inspected `npm run -s gate -- explain r5275` and saved `scripts/02-checkpoint.sql`. Run it with `npm run -s gate -- db "$(cat PATH/02-checkpoint.sql)"`.

### Why

An engineer deciding whether to detach needs to separate waiting for a host, executing a test file and waiting for the job's evidence to be accepted.

### What worked

The query reads the installed schema and scopes the request by ID and tree. Both job and item joins include the server instance. The first ARM test report arrived 4.282 seconds after job start, following 34.019 seconds in the queue. The ARM typecheck ran in 4.786 seconds.

### What didn't work

The installed service cannot emit the new progress fields before deployment. At 46 seconds the x64 tests and typecheck were both waiting for memory. The scheduler reported 49.7 GiB of 50.2 GiB planned and predicted another 1.0 and 3.1 GiB respectively.

### What I learned

The initial completion estimate of about 15 minutes moved to about 20 minutes at the one-minute tick. A remaining-time estimate is neither an event timestamp nor a count of reports.

### What was tricky to build

`scripts/01-compare-judgments.sql` needs a schema 5 database. The checkpoint timing query only uses the existing tables. A left join preserves jobs that have not reported yet.

### What warrants a second pair of eyes

The checkpoint query counts physical item reports per job. It is appropriate for this run. It does not replace the live membership calculation when requests share a subset.

### What should be done in the future

Compare raw and submitted verdicts after a planned service upgrade. Keep the ticket override local to review.

### Code review instructions

Check both SQL scripts against tools/gate/docs/db.md, then compare the local and shared progress samples above.

### Technical details

The service was 0cfb9f, request r5275, tree f1caa7170257d3bc. The transferred snapshot corresponds to 434c541. Subsequent ticket-only notes are inert.

## Step 4 — Compare the requests against physical job history

The milestone passed in 18 minutes 53 seconds. The later test passed in 2 minutes 17 seconds. Both used exactly the same x64 jobs. The second request did not make the tests themselves run eight times faster. It arrived late enough to share remaining work and reuse completed ARM results.

### Prompt context

See Step 1. The corrected manifest fixture is in f398523 and the feedback implementation is in 6c1ead1.

### What I did

Ran `npm run -s gate -- test --base 16fc40f` on the corrected code while checkpoint r5281 was active. I extended `scripts/02-checkpoint.sql` to select the three (request, tree) pairs and ran it against the service's read-only database. Only ticket content changed between r5281 and r5444.

### Why

The additional test verified the correction through the normal test event and measured whether a request for the same work actually reused it. The service saw the same input fingerprints and the same linked configuration, 9ed7ae76821b.

### What worked

| Physical job | Architecture | Queue, ms | First report after start, ms | Execution, ms |
|---|---|---:|---:|---:|
| j5283 tests | arm64 | 8 | 41,121 | 91,189 |
| j5285 typecheck | arm64 | 91,199 | 10,518 | 10,518 |
| j5282 tests | x64 | 1,021,267 | 52,589 | 105,868 |
| j5284 typecheck | x64 | 1,127,138 | 6,326 | 6,326 |

The checkpoint ran 60 items in 1,133,464 ms. Both architectures passed 285 checks, skipped 5 and passed typechecking. Test r5444 on 5bb2a5dd3721fd15 took 137,267 ms. It ran zero new items, shared 30 and used 30 proofs. The SQL repeats j5282 and j5284 for both requests. Deduplicate by server and job before summing work. A job's queue time can exceed the age of the request that later joins it.

### What didn't work

Checkpoint r5275 was superseded after the invalid manifest input described in the core diary. The command `npm run -s gate -- log r5275 test/tools/gate@arm64 --tail 2500` showed `Unexpected token 'c', "changed af"... is not valid JSON`. Both replacement requests passed. The ETA for r5281 at elapsed 16:06 said about 2 hours 45 minutes more. At elapsed 17:08 it said about 2 minutes more.

### What I learned

The x64 test waited 1,021,267 / 1,133,464 or about 90% of the checkpoint wall time before it started. Its first report arrived another 52.589 seconds later. Distinguishing queued, running and reported work matters even if none has yet been credited. The second request joined after 996,197 ms of the first request. The two estimates refer to different moments in the queue.

### What was tricky to build

The installed server predates this implementation. The measured history confirms job identity, queueing and reuse. The in-process gate exercised the new view directly and the test fixtures exercised the recorder. The shared database was never migrated.

### What warrants a second pair of eyes

A test request can affect the rank of work it joins. This observation cannot establish a causal speedup. Do not use repeated submissions to manipulate queue position.

### What should be done in the future

Use the SQL comparison on a schema 5 snapshot once the service is upgraded. Measure ETA calibration separately from notification lead.

### Code review instructions

Read `scripts/02-checkpoint.sql` with the table above and check the two verdicts with `npm run gate -- status r5281 r5444` while the server retains them.

### Technical details

Removed the ticket link with `npm run -s gate -- unlink` and checked task e56a. The guide PDF contains the design written before implementation. The diary carries measured results and corrections.

## Step 5 — Redeploy the merged Gate and check the live handoff

> redeploy

### What I did

I used the clean `ctk-gate/evidence` worktree at `5c5aa81`. Its Git tree `37be22831b5c6c329729f07e86e444661e9813ce` matched the merge of PR #103 at `a2164f8`. The unrelated development checkout remained untouched. The deployment used config `6b55bd75cb155a06` without local overrides.

From that checkout I ran the commands saved in `scripts/04-backup-a2164f8.sh`, then `node /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/gate-core/ttmp/2026/12/13/CTK-GATE-FEEDBACK-001--gate-progress-and-judgment/scripts/05-redeploy-a2164f8.mjs`. The second command invoked the normal `serverCommand` down and up operations. I ran `npm run -s gate -- hosts`, submitted `npm run -s gate -- test --base f5dfe78 --suites typecheck/tools/gate` in tmux and compared production with the snapshot using the commands in `scripts/06-verify-a2164f8.sh`. All times below are UTC on 2026-12-13.

### Why

The service was still recording schema 4. A source update alone would leave the old scheduler running. The application copies preserve the previous code, and SQLite's online backup API captured committed data while the scheduler was accepting requests. The scheduler JSON and lines are separate file copies made before shutdown. They do not form an atomic snapshot with SQLite.

### What worked

- Both hosts have `backups/pre-a2164f8-20261213T2347Z/app` under their Gate directories. On uu the same backup directory holds `gate.db`, `scheduler.json` and `lines/`. The database passed `PRAGMA quick_check` with 439 requests.
- Preflight verified both SSH connections, dry-run transfers, the previous PID and the absence of a running timed measurement. The timing request r5464 had passed at 23:48:25.744.
- At 23:49:24.784 PID 3324090 received SIGTERM. The new process read 97 requests and 4,201 jobs from the shutdown snapshot by 23:49:39.974. PID 443634 listened at 23:49:46.308 with code `b24aba9e4bbc`. The interval from SIGTERM to listening was 21.524 seconds.
- At 23:49:46.719 uu had reclaimed six of six job directories and bling two of two. The database showed jobs j5166, j5168, j5169, j5389, j5440, j5441 and j5509 still running. The earlier timeouts of j5428 and j5172 at 23:47:46 and 23:47:53 preceded shutdown.
- Schema 5 retained every backed-up (server, id) pair. The eight other requests active at backup remained active, as did the later checkpoint r5466. The scheduler's retained set and the historical database cover different time ranges.
- The checksum comparison found no changes on either host. Smoke request r5525 ran one uncached x64 typecheck in 6,915 ms including queue time. Both `requests.verdict` and `judgments.verdict` read `pass`.

### What didn't work

The Node command above printed `the server did not start: see the log above` and `AssertionError [ERR_ASSERTION]: Expected values to be strictly equal: 1 !== 0` at the assertion for `serverCommand(['up'])`. The startup probe returned at 23:49:37.343, before restore completed. I checked `server.pid`, `server.log` and the live CLI before deciding against a second launch.

The first run of the verification commands used `unixepoch('2026-12-13T23:49:24Z')*1000` in the job query and raised `sqlite3.OperationalError: no such function: unixepoch`. Script 06 uses UTC milliseconds computed locally. The rerun succeeded.

### What I learned

The built-in three-second probe was shorter than the observed 11.751 seconds from the deployment log entry to listening. Check actual process readiness before reacting to a failed startup probe. Clients disconnected during the handoff can resume with `npm run gate -- wait ID`.

### What was tricky to build

SSH connection reuse kept both transfers within half a second after shutdown was confirmed. The scheduler's save and restore dominated the elapsed time. The one-time script pins the previous PID and expected hash and deliberately retains the original assertion for reproducibility.

### What warrants a second pair of eyes

The post-deployment smoke covered the new recorder and an x64 typecheck. It did not rerun the earlier two-architecture checkpoint. The executor reports and checksums verify bling's deployment.

### What should be done in the future

Consider a readiness probe in `tools/gate/src/deploy.ts` that distinguishes ongoing restore from process exit. No service source changed during deployment.

### Code review instructions

Review the three operations in `scripts/` (04 through 06) in sequence. Only the verification script is intended for repeat reads. Use the merged checkout as its working directory. The backup and handoff scripts describe a single production operation.

### Technical details

The live database is `/home/manuel/ctk-uu/gated/state/gate.db` on uu. Application directories are `~/ctk-uu/gated/app` on uu and `~/ctk-arm64/gated/app` on bling. The source deployment was PR #103, merge `a2164f8`. The operational record stays on the local ticket branch.
The first `git diff --cached --check` reported `scripts/04-backup-a2164f8.sh:16: new blank line at EOF.` I removed the extra blank line before committing.
