---
Title: Implementation diary
Ticket: CTK-OS-005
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
LastUpdated: 2026-12-20T10:57:35.984583-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary


## Step 1: Start a separate debugger on the merged runtime

Glass starts at `9ef4834`, the two-parent merge on [Courier PR 129](https://github.com/go-go-golems/compiler-toolkit/pull/129). The PR is a draft during checkpoint r11942.

### Prompt Context

**User prompt (verbatim)**

> do it

**Assistant interpretation** Consolidate both Courier branches, submit one PR and build Glass for offline inspection, replay and branching.

**Inferred user intent** Preserve the strongest work in each prototype and give it a concrete OS client.

### What I did

Created the CTK-OS-005 worktree and ticket. Inspected the home, worker, service contracts, logical images and compiler.

### Why

Keep the new UI off the shared compiler PR. A read-only query avoids the automatic recovery performed by `Home.open`.

### What worked

The esbuild browser probe bundled the existing planner, Wasm backend and web runner in 431,513 bytes before minification. SQLite with `readOnly: true` returned 1 from `select 1`. The base64 probe round-tripped byte 255.

### What didn't work

No blocking failures in the compiler or database probes.

### What I learned

The home releases completed images and old answers from its working state. Its append-only decisions retain both.

### What was tricky to build

The worker module imports Node code even for passive replay.

### What warrants a second pair of eyes

Check the replay bundle for imports of storage, channel or native execution.

### What should be done in the future

Use the original worker for demo capture and only a detached process for the UI.

### Code review instructions

Compare `Home.open` with `openStore` and read `Process.image` then `Process.thaw`.

### Technical details

The parent was verified by r11934 on both architectures. The distinct parent gate and Glass gate are tracked separately.

## Step 2: Give the worker and debugger one portable request path

Split the existing Wasm runner and the worker request boundary from Node-specific code. Added a passive journal reader.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Consolidate both Courier branches, submit one PR and build Glass for offline inspection, replay and branching.

**Inferred user intent** Preserve the strongest work in each prototype and give it a concrete OS client.

### What I did

Moved outgoing, deliver and inspect into replay.ts. The image and wire codecs share standard base64 primitives and retain canonical re-encoding. Added SQLite owner and invalid-byte checks.

### Why

The UI needs the same buffer and memory rules as the worker. Opening a new home would change authority.

### What worked

The replay-only browser probe bundled successfully at 314,187 bytes unminified. Focused test r12008 was submitted for both architectures.

### What didn't work

No implementation failures at submission. Browser launch verification is still pending.

### What I learned

The Node-only imports were concentrated in the native engine, identity provider and home.

### What was tricky to build

Base64 decoding can throw before the image validator runs. The decoder reports the image field in that case.

### What warrants a second pair of eyes

Review the codec change for large-image performance and the exported replay surface.

### What should be done in the future

Verify the browser on both a recursive program and a file reader.

### Code review instructions

Read os/courier/src/replay.ts beside the shorter worker, then store.ts and home.test.ts.

### Technical details

The image test adds one negative example per mode, bringing the expected minimum to 105.

## Step 3: Walk the recording and resume a real image

Added a Glass workspace that imports the replay surface from `a673280`. It partitions the decision stream by process and reconstructs every pre-reply image with compiled code.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Consolidate both Courier branches, submit one PR and build Glass for offline inspection, replay and branching.

**Inferred user intent** Preserve the strongest work in each prototype and give it a concrete OS client.

### What I did

Used the worker to record tree(3) and wc. Added eight tests covering every tree stop, typed fields, file buffers, forks, incomplete runs, changed payloads and finish checks. Registered the workspace on both architectures.

### Why

Saving compact images permits a fresh resume at any visible request. Recorded answers are only usable when the full call matches.

### What worked

`node --conditions=ctk-source test/trace.test.ts` in os/glass passed eight cases. The tree returned 210, then 225 after replacing reply 2 with 25. EOF at read 2 reached a different request 3.

### What didn't work

`npm run -s gate -- test --base 9ef4834 --suites test/os/glass,typecheck/os/glass --detach` submitted r12014, which reported “supersedes r12008”. The complete focused verdict must include Courier again.

### What I learned

The demo records 15 tree and 27 wc requests. A failed comparison must stop before applying any effects.

### What was tricky to build

A parked image waits at the current call. A periodic save can instead wait on the following request. Match their numbers directly.

### What warrants a second pair of eyes

Review the equality check and the loss of recorded authority after a fork.

### What should be done in the future

Build and exercise the offline viewer.

### Code review instructions

Read trace.ts from the constructor to resume, then the EOF test.

### Technical details

The suite count follows the eight behavioral tests. Gate plan fixtures were regenerated with `npm run -w tools/gate plans:update`.

## Step 4: Build a standalone inspector and compare saved images

The browser app on `9aa5980` displays logical frames, saved words, memory changes, file handles, console output and the original owner. Replay and a single changed reply run entirely inside a local WebAssembly instance.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Consolidate both Courier branches, submit one PR and build Glass for offline inspection, replay and branching.

**Inferred user intent** Preserve the strongest work in each prototype and give it a concrete OS client.

### What I did

Built a React and Redux viewer with an esbuild entry, embedded journal data and restrictive content policy. Added the ninth regression test. It changes a saved word without changing the next call.

### Why

An unchanged request cannot establish that the rest of the saved state agrees. Compare the canonical logical image at every park and save before using it.

### What worked

Nine single-file tests passed. Chrome 138 with networking disabled passed the ticket script twice. A CLI run moved six times in 27 requests and produced 12 244. Request 4 in the separate export showed a verified 244-byte parked image.

### What didn't work

The sandboxed `python3 -c` Playwright launch with `p.chromium.launch(args=["--no-sandbox"])` failed to return. The system Chrome probe in a temporary profile worked. `npm run -s courier -w os/courier -- run examples/wc.wat --file /home/ada/log.txt=examples/log.txt --every 4 --journal "$d/home.sqlite"` in the sandbox printed `native is gone: examples/wc.wat goes on at web`, `web is gone, and no node is left` and `examples/wc.wat: unfinished after 0 requests and -1 moves`. It ran successfully outside the sandbox.

### What I learned

The browser build with two sample histories occupies 562,813 bytes. A one-process CLI export with the same viewer occupies 552,652 bytes.

### What was tricky to build

The before-reply view must withhold the last handle and console updates. At the fork the worker identity disappears. The original remains available.

### What warrants a second pair of eyes

Check the trust model for exported files and the stopped status at an unexpected request.

### What should be done in the future

Record the final gate receipts after the queue drains.

### Code review instructions

Build from the root with `npm run build -w os/glass`. Run `python3 "$t/scripts/check-ui.py"` with Chrome installed. Select tree request two, enter 25 and fork.

### Technical details

The original home.sqlite file hashed to `ac1a1abcb4d846a5dac220c447f6db8dabc2a28cbc890456f3665807358f76a9` both before and after export. SQLite may create WAL sidecars on read. The combined intermediate request r12020 replaced r12014.

## Step 5: Document the two experiments and scope the checks

The Glass product commit is `d928eec`. It is stacked on Courier’s merged compiler and runtime.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Consolidate both Courier branches, submit one PR and build Glass for offline inspection, replay and branching.

**Inferred user intent** Preserve the strongest work in each prototype and give it a concrete OS client.

### What I did

Added the operating guide and example API, related five files to this ticket and verified the project links. Documented private journal handling, the guest trust boundary, the request axis and fork behavior.

### Why

The 94-demand default plan follows the workspace catalog update to unrelated targets. The stacked changes directly reach os/courier, os/glass and tools/gate. The separate parent checkpoint still covers shared compiler code.

### What worked

The Markdown target check and `docmgr doctor --ticket CTK-OS-005 --stale-after 30` passed. The full offline interaction script passed after image verification was added.

### What didn't work

The initial Python relative-link assertion failed in the companion ticket with `AssertionError: ../../../../../../packages/continuations/src/lower.ts`. Corrected the same directory count in the Glass index.

### What I learned

The plan includes every workspace when a new package is registered. Selecting the six test and typecheck suites covers eight demands including the two OS workspaces on both architectures.

### What was tricky to build

An agent test request replaces earlier ones. The final request includes all three workspaces at once.

### What warrants a second pair of eyes

Check how the gate counts cross-workspace test inputs such as the CLI log and WAT program.

### What should be done in the future

Record the final receipts.

### Code review instructions

Review os/glass/README.md and compare the file and memory examples in test/trace.test.ts.

### Technical details

Focused r12029 replaces r12020. Companion commit `add866d` only changes CTK-OS-004 ticket files.

## Step 6: Record cross-architecture verification

Commit `e37d7dd` documents the debugger. Merge `cba836c` brings the four CTK-OS-004 ticket updates onto Glass without changing any runtime files.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Consolidate both Courier branches, submit one PR and build Glass for offline inspection, replay and branching.

**Inferred user intent** Preserve the strongest work in each prototype and give it a concrete OS client.

### What I did

Reviewed the diff against add866d, compared local guide links and recorded the [focused verdict](../sources/r12029.txt).

### Why

Worker and replay code share behavioral tests. A type check in isolation would miss decisions made before their reply and transferred bytes.

### What worked

r12029 passed 72 items. Each mode passed 105 Courier and nine Glass cases on uu and bling. The gate suite passed 287 cases with five skips. All three type checks passed.

### What didn't work

No new failures in r12029. The five gate skips remain skips.

### What I learned

Of the 72 items, 34 ran, 36 shared jobs and two were already proven.

### What was tricky to build

The default plan still reaches 94 demands on the catalog edit. The final narrowed checkpoint uses the pushed parent as base.

### What warrants a second pair of eyes

The broader compiler checkpoint r11942 is distinct from the scoped Glass verification.

### What should be done in the future

Look at PR #129 for the shared compiler verdict.

### Code review instructions

Read the test scope from sources/r12029.txt, then inspect the UI smoke script.

### Technical details

`npm run -s gate -- plan checkpoint --base add866d` showed changes in os/courier, os/glass and tools/gate. The selected test and typecheck suites address exactly those workspaces.

## Step 7: Stack Glass and the six OS experiments on the repaired Courier branch

The combined PR uses `ctk-os/research` as its head and `ctk-os-004/courier` as its base. The merge includes both recovery fixes from #129. Existing project commits and ticket references retain their identities.

I verified the offline debugger, the two-window document workflow and the guest serial path from the resulting worktree. I kept the scheduler request focused on the operating systems, their dependent textbook and the gate configuration.

### Prompt Context

**User prompt (verbatim)**

> address code review issues on #129, open stacked glass PR and six-project ressearch PR (you can group them in one PR)

**Assistant interpretation** Open one stacked review for CTK-OS-005 through CTK-OS-011 after repairing #129.

**Inferred user intent** Give reviewers a diff containing only the experiments and their supporting changes above Courier.

**Commit (code)** `3ce235b` merges `682e902` into `d8a9aa5`.

### What I did

Confirmed the parent branch head on GitHub, merged it into the research worktree, resolved the expected suite-count conflict and checked the merge base. The diff against the Courier parent has no edits to `packages/` or `apps/`.

### Why

The instruction permits grouping both dependent branches. A single PR preserves the separate implementation commits, avoids duplicating the compiler review and keeps the experiment index together.

### What worked

`npm run -s build -w os/glass` produced a 562813-byte offline page with two recorded processes. `/home/manuel/.pyenv/versions/3.11.3/bin/python3 ttmp/2026/12/19/CTK-OS-005--glass-time-travel-debugger-for-courier/scripts/check-ui.py` replayed 210, forked to 225 and returned to 210. The cursor, changed bytes, EOF divergence and mobile width checks passed. `/home/manuel/.pyenv/versions/3.11.3/bin/python3 ttmp/2026/12/19/CTK-OS-009--patchos-a-capability-driven-desktop-document-workflow/scripts/01-review.py` showed the denied refresh between revisions two and three. `timeout 12 make -s -C os/seed run` printed SEED PASS.

### What didn't work

`git merge --no-ff --no-commit ctk-os-004/courier` reported `CONFLICT (content): Merge conflict in .gate.d/10-suites-packages.ts`. I kept all the new suites and counted the additional cases. `python3 ttmp/2026/12/19/CTK-OS-005--glass-time-travel-debugger-for-courier/scripts/check-ui.py` failed with `ModuleNotFoundError: No module named 'playwright'`. Python 3.13.2 was selected in this worktree. The installed Python 3.11.3 has the browser dependency and ran both scripts unchanged.

### What I learned

The base Courier count of 104 grows by two for the review regressions and by one for the Glass malformed byte encoding case. The stack therefore expects 107 cases per checks mode per host.

### What was tricky to build

Adding OS workspaces changes the npm workspace list. The planner consequently considers dependent suites across the repository. The lockfile diff contains additions only. The focused request includes all changed TypeScript workspaces and the textbook. Seed runs separately in QEMU.

### What warrants a second pair of eyes

Review the request and reply extraction in `os/courier/src/replay.ts` alongside `os/glass/src/trace.ts`. Replaying a saved state must never call a live service. Keep HTML exports private.

### What should be done in the future

Merge #129 before this PR, then verify the base is main and the review diff still contains only the expected work.

### Code review instructions

Run `git diff --stat 682e902...3ce235b`, open `os/README.md` and inspect the seven independent experiment records. The recovery schedules live in the parent.

### Technical details

The parent passed r12055. `npm run -s gate -- plan checkpoint --base 682e902` preceded `npm run -s gate -- checkpoint --base 682e902 --suites test/os/courier,typecheck/os/courier,test/os/glass,typecheck/os/glass,test/os/keys,typecheck/os/keys,test/os/continuum,typecheck/os/continuum,test/os/garden,typecheck/os/garden,test/os/postbox,typecheck/os/postbox,os/pulse,os/textbook,test/tools/gate,typecheck/tools/gate --detach`. The narrowed checkpoint r12059 passed all 96 items, 89 run and seven already proven. Courier passed 107 and Glass nine cases per mode on each host. See [the captured verdict](../sources/r12059.txt).
