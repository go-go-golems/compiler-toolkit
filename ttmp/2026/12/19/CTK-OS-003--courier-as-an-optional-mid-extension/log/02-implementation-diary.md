---
Title: Implementation diary
Ticket: CTK-OS-003
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-19T18:24:25.721464354-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary


## Step 1: Start from the reviewed compiler

I created an isolated implementation branch from the build that produced the review failures. The original design ticket was present only in the main working directory. I copied that ticket here to keep the design, tests and code together.

### Prompt Context

**User prompt (verbatim)**

> implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> then when done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Implement and verify CTK-OS-003, preserve review evidence and publish a full technical article.

**Inferred user intent** Make the modular compiler and kernel useful to the next contributor and explain their behavior from actual measurements.

### What I did

Checked worktrees and branch tips, copied CTK-OS-003 into the new worktree, created this log and added a vault task. Installed the locked workspace dependencies with `npm install --offline --ignore-scripts --no-audit --no-fund`.

### Why

The base contains the module and continuation utilities. Main alone lacks them.

### What worked

The worktree started clean at c22d462. The offline install added 117 packages.

### What didn't work

`git worktree add -b ctk-os-003/modular-courier /tmp/ctk-os-003-courier c22d462` failed with `fatal: cannot lock ref 'refs/heads/ctk-os-003/modular-courier': unable to create directory for .git/refs/heads/ctk-os-003/modular-courier`. Repeating with permission to update Git metadata succeeded. `cat ../go-go-parc/AGENTS.md` reported `No such file or directory`. I used the vault skills and existing notes.

### What I learned

The application already has a planner and an engine split. The compiler parts can move without moving the runner.

### What was tricky to build

The source branch and main each carry different ticket notes. The review checks stay in the main ticket until ported as regression cases.

### What warrants a second pair of eyes

Avoid editing the colleague's branch or staging unrelated vault files.

### What should be done in the future

Extract the planner and make it host independent.

### Code review instructions

Compare this branch against c22d462. Use that revision for gate requests.

### Technical details

The original vault has two unrelated untracked files. Only the new project report is in scope.

## Step 2: Give the compiler its own workspace

Committed the request and design in 620c54d. Moved the stop analysis and generated entry points into the optional package.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Implement and verify CTK-OS-003, preserve review evidence and publish a full technical article.

**Inferred user intent** Make the modular compiler and kernel useful to the next contributor and explain their behavior from actual measurements.

### What I did

Kept SHA-256 in Courier. The plan serializes the Mid module, graph, profile and features. The test supplies a typed service list and a graph that counts callback evaluations. Added fresh helper names after the first gate run.

### Why

Each mutating build needs its own module descriptor, instruction graph and metadata. An ordinary backend must be able to consume the original.

### What worked

The four cases in `cd packages/continuations && node --conditions=ctk-source --test --test-isolation=none test/plan.test.ts` passed. Focused gate r11766 passed 28 items in 89 seconds before the name change.

### What didn't work

`npm run -s gate -- plan test --base c22d462` failed with `gate: Command failed: git -C /tmp/ctk-os-003-courier add -A`, `error: unable to create temporary file: Read-only file system`, `error: .gate.d/10-suites-packages.ts: failed to insert into database` and `fatal: updating files failed`. Repeating with Git metadata access worked.

### What I learned

Normalizing memory.size before liveness removes the disappearing definition from the frame.

### What was tricky to build

Generated helper symbols must stay separate from user names even when the external entry name is fixed.

### What warrants a second pair of eyes

Review private snapshot reconstruction and the default identity when no digest function is supplied.

### What should be done in the future

Exercise both ordinary and resumed behaviors under native code and WebAssembly.

### Code review instructions

Read packages/continuations/test/plan.test.ts, then plan.ts and lower.ts.

### Technical details

Run `npm run -s gate -- test --base c22d462 --suites test/packages/continuations,typecheck/packages/continuations,test/os/courier,typecheck/os/courier --detach`. The package checks source separately without host types.

## Step 3: Protect the guest's original address space

The extraction landed in 2ae00cd7f307527a0132dd3b91ee4b586ada4a4b. Added an opt-in Mid pass to keep guest memory semantics intact when a transformation appends storage.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Implement and verify CTK-OS-003, preserve review evidence and publish a full technical article.

**Inferred user intent** Make the modular compiler and kernel useful to the next contributor and explain their behavior from actual measurements.

### What I did

Expanded scalar and SIMD widths through accessWidth. Widened lengths and offsets before addition. Covered both ends of a copy and preflighted the destination of fill. Matched frame and image budgets in both directions.

### Why

The engine now has extra pages for temporary frames. Its physical bound permits an access the original program could never make.

### What worked

`cd packages/mid && node --conditions=ctk-source --test --test-isolation=none test/fixed-bounds.test.ts` passed. `cd os/courier && node --conditions=ctk-source --test --test-isolation=none --test-name-pattern='web |stop twice' test/extent.test.ts` passed both tests. `npm run -w tools/gate plans:update` recorded 19 cases and 176 families.

### What didn't work

No local regression failed. The pass has to run before writing the helpers. Applying it to the generated accesses would trap valid frame writes.

### What I learned

The caller chain can span multiple stops. A bound on the latest scratch write alone cannot constrain it.

### What was tricky to build

Account for each popped frame and all retained callers after thaw. Keep the default of 16 scratch pages as a resource policy shared with the original build, and the existing 64 MiB wire-image limit.

### What warrants a second pair of eyes

Check the limit at byte 65536 with length zero, and address -1 with offset 1.

### What should be done in the future

Qualify all shared Mid consumers at the final checkpoint.

### Code review instructions

Inspect packages/mid/src/legalize.ts and os/courier/test/extent.test.ts. The migration check in process.test.ts now compares logical state on two continuous engines and separately migrates through fresh engines.

### Technical details

Submitted `npm run -s gate -- test --base c22d462 --suites test/packages/continuations,typecheck/packages/continuations,test/os/courier,typecheck/os/courier,test/packages/mid,typecheck/packages/mid --detach` as r11774. The gate fixture changes add the new test and typecheck families.

## Step 4: Separate grant, replay and storage

Memory changes landed in 49707478d2041402edfb88c1dc777710523498f6. Gate r11774 passed all 63 items in 2:16. Mid passed 117 cases in each mode, the continuation package four and Courier 80 per mode on each architecture.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Implement and verify CTK-OS-003, preserve review evidence and publish a full technical article.

**Inferred user intent** Make the modular compiler and kernel useful to the next contributor and explain their behavior from actual measurements.

### What I did

Replaced the text journal with a SQLite decision log. Added passive discovery, channel-bound admission and generation checks. Recorded the move with each answer. Pinned the file set and checked read destinations before sending requests. Split guest failures from transport failures. Added offline inspection and placement reconciliation.

### Why

A worker can die after committing D while its image waits for C. Repeating the old placement policy on C strands the process or writes an obsolete checkpoint.

### What worked

`cd os/courier && node --conditions=ctk-source --test --test-isolation=none --test-name-pattern="present owner|recovered process|failed insert" test/home.test.ts` passed all three. The recovery.test.ts edit loop passed six cases. Gate r11783 passed 32 items including the migrated protocol and storage tests before the additional six.

### What didn't work

The injected SQL trigger produced `injected` as expected. The test verifies that aborting the insert leaves no acknowledged output, then reopens after a real commit. No unexpected failure in the focused gate.

### What I learned

SQLite json_extract on an empty object returned null in the local probe. A zlib gzip round trip returned `probe`. Node’s standard library covers both.

### What was tricky to build

A grant retry must see the original admitted image even after a save. Each worker loop remembers the last generation it actually started. Worker identity belongs to the channel.

### What warrants a second pair of eyes

The fault scheduler supplies a recording store to enumerate prefixes without opening a database per simulated state. Production defaults to the same SQLite code path in memory or on disk.

### What should be done in the future

Measure the real cross-host execution. Test the final owner and scheduler changes with the added recovery cases.

### Code review instructions

Trace store.ts through Home.commit, apply, request, waiting and admit. Inspect test/recovery.test.ts and test/home.test.ts.

### Technical details

Single-writer store, one immutable incarnation per process name and database, generation per admission, revision per offer, one sequence per request. The first insert of an effect includes the reply, console delta and cursor update.

## Step 5: Carry a native checkpoint across two gate jobs

Committed the kernel in 1c3002d738814d2960811395fa3bc8923a3e722b. The checkpoint for that revision is r11788. The source and destination jobs have their own declared inputs and use the same native CLI protocol as a normal launch.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Implement and verify CTK-OS-003, preserve review evidence and publish a full technical article.

**Inferred user intent** Make the modular compiler and kernel useful to the next contributor and explain their behavior from actual measurements.

### What I did

Added scripts/01-transfer.ts and gate/45-transfer.ts. Captured two independent wc runs at request 3 on uu. Sent their compressed committed histories as a named input to bling. In the second run the harness drops the reply to request 4 and kills the native worker after commit.

### Why

The two independent local comparisons could both pass without any data crossing architectures. The input to the destination must be the precise record that the source produced.

### What worked

`npm run -s gate -- test --base c22d462 --suites task/courier-capture --arch x64 --detach` passed as r11893 in 19 s. `npm run -s gate -- test --base c22d462 --suites task/courier-restore --arch arm64 --detach` passed as r11898 in 12 s. Both runs ended with 27 sequential perform records, eight dots and 12 244. The restarted run used generation 3.

### What didn't work

One `npm run -s gate -- status r11788` returned `gate: no forwarded socket from manuel@uu after 15 s: `. Retry reached the scheduler. During inspection `tail -4 /tmp/ctk-os003-{checkpoint,costs}.log` reported `tail: option used in invalid context -- 4`. Using `tail -n 4` corrected it. `sed -n '1,75p' packages/run/src/web.ts` reported `sed: can't read packages/run/src/web.ts: No such file or directory`. The implementation is under src/run/web.ts.

### What I learned

The same program reaches byte-identical 238-byte images in two different incarnations. The authority must keep its identities outside the serialized guest.

### What was tricky to build

No concurrent writer is transferred. The source closes its database first. A replay of its committed rows reconstructs the destination. This measures a staged move, not a live distributed database.

### What warrants a second pair of eyes

Check the content digests, distinct incarnation IDs and the 1..27 assertion. The transfer fixture includes public example data only.

### What should be done in the future

Finish the cost study and final gate, then preserve the report.

### Code review instructions

Read sources/01-uu.txt and sources/02-bling.txt and trace step() in the script. Filter the capture log with `grep -E 'CAPTURE |SIZE |COURIER_BUNDLE |native on x64'` before submitting restoration.

### Technical details

Linked the ticket gate definitions temporarily. Timing r11896 uses the earlier ticket’s actual 05-courier-costs.mjs. The source program snapshot is 8,802 ASCII characters. At the stop the home has committed a read of 32 bytes and putc(46).

The order and size job `npm run -s gate -- test --base c22d462 --suites task/courier-orders --arch x64 --detach` passed as r11901. I fetched its log after completion and saved the relevant lines as sources/03-orders.txt. Both orders returned 495 and 505 respectively with three stops. At depth 10 the tree run wrote 4,093 frames over 2,047 stops. Full stacks would have contained 20,481 frames. The generated wc WebAssembly occupied 1,493 bytes versus 488 for the ordinary version. The earlier study reported 1,528 bytes. The new input-value count is taken before optimization, so the old optimized input count is not directly comparable.

## Step 6: Write and check the project report

The transfer evidence and gate definitions landed in 08629b2. I added the full project report as a reference document and prepared the vault frontmatter separately.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Implement and verify CTK-OS-003, preserve review evidence and publish a full technical article.

**Inferred user intent** Make the modular compiler and kernel useful to the next contributor and explain their behavior from actual measurements.

### What I did

Traced the first block of wc and the two sum frames. Derived the total request count and the recursive frame counts. Wrote a small cross-check for the captured image, input program, receiver records and four build orders.

### Why

A number in a report needs an observable source. The gate receipts make it possible to compare the actual JSON in the article with the captured bytes.

### What worked

`python3 $t/scripts/03-check-report.py` printed `Both transfers, the image, four build orders, and the Markdown fences agree.` A PyYAML probe parsed a sample project field. No unrelated vault files were selected.

### What didn't work

`docmgr doctor --ticket CTK-OS-003 --stale-after 30` first reported `frontmatter delimiters '---' not found` for scripts/README.md. Adding metadata exposed `missing_numeric_prefix — file without numeric prefix`. Moved it to reference/02-reproducing-the-courier-experiments.md and updated references. Doctor then reported `All checks passed`. Early shell globs produced `zsh:1: no matches found: os/courier/bench*` and `zsh:1: no matches found: ttmp/*/*/*/CTK-OS-002*/gate/*courier*`. The study and configuration are in the previous ticket's scripts/05-courier-costs.mjs and gate/75-lowering-costs.ts.

### What I learned

The implementation input counter records a different stage than the older script. The report separates these counts and uses emitted Wasm for directly comparable sizes.

### What was tricky to build

`npm run -s gate -- test --base c22d462 --detach` also submitted r11903. I initially read TEST_TAKES as the entire test plan. That missed two event-specific joins in .gate.d/46-js-front-end.ts. See the correction below. I canceled only that extra request with `npm run -s gate -- cancel r11903`. It is not evidence of a pass.

### What warrants a second pair of eyes

Check the distinction between the 238-byte image and the full bundle. Two different incarnations reached the same digest.

### What should be done in the future

Add completed measurements and the gate outcome to both copies of the report.

### Code review instructions

Use the ticket source files and the reproducibility reference. Check the example's read offset, count and saved arguments against the decoded bundle.

### Technical details

The receiving job uses the original CLI worker over pipes. Its SQLite store is rebuilt after the original store closes. There is no concurrent cross-machine home.

## Step 7: Repeat the baseline when the timings disagree

I used the exact earlier Courier workload for both builds. A large apparent cost increase warranted another comparison under similar scheduling conditions.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Implement and verify CTK-OS-003, preserve review evidence and publish a full technical article.

**Inferred user intent** Make the modular compiler and kernel useful to the next contributor and explain their behavior from actual measurements.

### What I did

Ran `npm run -s gate -- timing --label os003-courier-1c3002d` on uu as r11896. Created a temporary detached worktree for c22d462, linked its own ticket configuration and ran `npm run -s gate -- timing --label os002-courier-compare` as r11910. Repeated the new run with `npm run -s gate -- timing --label os003-courier-repeat` as r11912. All ran through tmux.

### Why

The first historical comparison mixed revisions with very different machine loads. Rerunning the baseline tests whether the earlier observation repeats.

### What worked

All three timing jobs passed. Each used nine rounds. The native loop medians of plain and resumable code were 1.331 and 1.323 ns per iteration on r11896. Native Fibonacci grew from 1.004 to 1.381 ns per logical call.

### What didn't work

The original prototype’s 1.853 ms fresh-engine median did not repeat. It measured 3.995 ms on the loaded host. CTK-OS-003 measured 3.517 and 3.561 ms. The new ranges overlap. The data do not isolate a speedup or slowdown caused by the change.

### What I learned

An isolated timing CPU does not guarantee identical whole-host conditions. The recorded one-minute loads at the beginning of the earlier and repeated prototype measurements were 0.65 and 22.83.

### What was tricky to build

The old ticket chooses the workload by label. Keep the os002-courier prefix to run the generated compiler path in that worktree.

### What warrants a second pair of eyes

The native runner uses a separate process. Its stop measurement includes that interface. Numbers are diagnostic, never a correctness gate.

### What should be done in the future

An interleaved study on a quiet machine could estimate smaller differences. The observed data suffice for the project report.

### Code review instructions

Compare sources/*.tsv with the older ticket’s sources/os002-courier.tsv. Each timing includes its host state. Cleaned trailing spaces in the state files for Git.

### Technical details

Verified both baseline files with cmp before removing the disposable detached worktree. Both experiment configurations are unlinked. The colleague's worktree remains untouched.

## Step 8: Publish and distinguish the outstanding gate requests

Measurements were committed in 9748a31. The user asked “do we need to run the checkpoint, really?” and “did we modify mid? is the checkpiont too eager?” I checked the actual Mid diff, the event joins and the remaining ledger before publishing.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Implement and verify CTK-OS-003, preserve review evidence and publish a full technical article.

**Inferred user intent** Make the modular compiler and kernel useful to the next contributor and explain their behavior from actual measurements.

### What I did

I wrote the same complete article to the ticket and the dated Projects folder of go-go-parc. Checked the YAML and compared the bodies, then staged only the new file. Pushed `d76b2a6fe60007d6aef093868e935d8d402fb2dc` and verified the remote main ref with `git ls-remote origin refs/heads/main`.

### Why

The report can describe the measured implementation while clearly separating pending downstream qualification. The workspace rules for a formal milestone still apply.

### What worked

The remaining ledger of r11788 at publication was 2,760 passed and 217 pending, all x86-64 JavaScript. The Courier, continuations and Mid suite demands were satisfied. The report checker and docmgr doctor passed. No other vault files were staged.

### What didn't work

`npm run -s gate -- status r11788 --verbose` returned `gate: status: unknown option --verbose (status takes --all, --head)`. I used `npm run -s gate -- ledger r11788`. I corrected my earlier assertion about the extra test event. The script .gate.d/46-js-front-end.ts adds front/js and test262/js specifically to test. I issued `npm run -s gate -- test --base c22d462 --suites front/js,test262/js --detach` as r11915 to cover both separately. It remains in progress.

### What I learned

The only production use of fixedBounds is packages/continuations/src/lower.ts. The Mid diff adds 27 lines in legalize.ts, 19 test lines and four documentation lines. The gate follows the shared workspace as a whole.

### What was tricky to build

A green application suite is distinct from a complete checkpoint. Neither request has a final verdict in this publication snapshot. The later commits concern ticket evidence and the report.

### What warrants a second pair of eyes

Review the gate ledger and the exact checkout before integration. No compiler branch push or PR was requested.

### What should be done in the future

Final downstream qualification is tracked separately in task lci7. The original workspace and the colleague’s branch stay unchanged.

### Code review instructions

Compare the vault commit with the ticket reference, then review the separate native transfer and cost receipts.

### Technical details

Go-go-parc path `Projects/2026/12/19/PROJECT REPORT - CTK-OS-003 - Moving compiled processes between machines with Courier - A Technical Deep Dive.md`. The branch is ctk-os-003/modular-courier. Gate monitors run in tmux as ctk-os003-checkpoint and ctk-os003-front.
