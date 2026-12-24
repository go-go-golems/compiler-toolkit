---
Title: Implementation diary
Ticket: CTK-OS-004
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
LastUpdated: 2026-12-20T10:53:52.880666-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary


## Step 1: Start from the two working implementations

I checked both gate logs and both branch tips before choosing an integration base. The original repository checkout has unrelated untracked work. It stays untouched.

### Prompt Context

**User prompt (verbatim)**

> do it

**Assistant interpretation** Consolidate both Courier branches, submit one PR and build Glass for offline inspection, replay and branching.

**Inferred user intent** Preserve the strongest work in each prototype and give it a concrete OS client.

### What I did

Opened ctk-os-004/courier at 32798e4 in an isolated worktree. Read 71132e0 and the corrected branch through b2cb4d8. Started the measurement with that branch’s updated memory workload on the existing explicit guard implementation.

### Why

A comparison of different kernels would tell us little. Use the same load/store loop on both layouts.

### What worked

The earlier r11788 passed its 2,977 items and r11915 met the 41,248-item frontend expectations. The earlier prototype also has a passing r11923. npm install --offline --ignore-scripts --no-audit --no-fund linked the workspaces.

### What didn't work

No integration verdict yet. The isolated root lacks the untracked os/IDEAS.md. I read it from the main working directory.

### What I learned

Dropping the isolated fixedBounds helper still leaves shared Mid changes relative to main. Both versions depend on the general continuation and SSA helpers.

### What was tricky to build

Record both parents and keep original ticket evidence in its branch history. Do not accidentally retain two memory transformations.

### What warrants a second pair of eyes

Bulk memory offsets, guest zero and near-4-GiB addresses need a separate argument from scalar access offsets.

### What should be done in the future

Port the combined event schedules and verify the replacement on both architectures.

### Code review instructions

Inspect git diff c22d462..b2cb4d8 and git diff c22d462..32798e4. Compare tests and event identities.

### Technical details

Submitted npm run -s gate -- timing --label os004-guarded from the branch with only the study updated. The scheduler runs it on uu.

## Step 2: Integrate the relocated guest and the protocol fault schedules

Both memory variants ran on uu, followed by focused correctness checks of the merged code.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Consolidate both Courier branches, submit one PR and build Glass for offline inspection, replay and branching.

**Inferred user intent** Preserve the strongest work in each prototype and give it a concrete OS client.

### What I did

I ran `git merge --no-commit --no-ff b2cb4d8`, resolved the package move, retained the SQLite store and applied the relocation to the extracted lowering. I ported both sets of memory tests, the every-prefix replay and mixed schedules. The service handles a divergent historical call as a terminal replay failure.

### Why

We need one in-tree implementation. The complete working history provides two independently reproducible references.

### What worked

r11930 and r11932 passed the identical timing protocol. Native memory medians were 3.179 and 2.868 ns. WebAssembly medians were 3.119 and 3.282 ns. `npm run -s gate -- test --base b09a630 --suites test/os/courier,typecheck/os/courier,test/packages/continuations,typecheck/packages/continuations,test/packages/mid,typecheck/packages/mid --detach` passed as r11934, 104 Courier cases per mode per architecture, 116 Mid and four continuation cases per mode, plus all three type checks.

### What didn't work

Git reported `Automatic merge failed; fix conflicts and then commit the result.` The initial `git restore --source=HEAD --staged --worktree -- .gate.d/10-suites-packages.ts os/courier/README.md os/courier/src/{cli,home,journal,plan,process}.ts os/courier/test/{home,process}.test.ts packages/continuations/src/lower.ts` reported `error: path 'os/courier/src/journal.ts' is unmerged`. I restored the other paths separately and resolved the modify/delete with `git rm -- os/courier/src/journal.ts`. Removed trailing spaces reported by git diff --check on measurement records.

### What I learned

Guest relocation has a WebAssembly cost on this kernel, and the original helper still leaves target-independent SSA changes in Mid compared to main.

### What was tricky to build

Preserve the exact offer when resending admission. Reconstruct home state from the prefix of decisions, including scheduler membership. Suppress periodic saves while replay is behind the committed boundary.

### What warrants a second pair of eyes

Review the offset saturation argument, volatile bulk guards, membership changes and duplicate messages. The targeted two-node crash and redirect probe traversed 4,956 states.

### What should be done in the future

Run the shared checkpoint against main and build Glass against the consolidated public API.

### Code review instructions

Read the comparison table in index.md, then the frame tests and the extended schedules. See both sources/*.tsv files.

### Technical details

The timing helper stays unlinked in normal operation. Host states and both measurement tables are tracked. packages/mid now matches the colleague’s corrected branch.

## Step 3: Publish one integrated pull request

The merge commit is `9ef483470ab983ab1fb69f5301af02f60c251a78`. [PR #129](https://github.com/go-go-golems/compiler-toolkit/pull/129) targets main.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Consolidate both Courier branches, submit one PR and build Glass for offline inspection, replay and branching.

**Inferred user intent** Preserve the strongest work in each prototype and give it a concrete OS client.

### What I did

Pushed ctk-os-004/courier, opened the draft and requested the shared checkpoint. Started the Glass worktree at the tested merge.

### Why

Reviewers can evaluate the compiler, relocation measurements and authority rules without the UI changes.

### What worked

The PR returned number 129 and the expected head. `docmgr doctor --ticket CTK-OS-004 --stale-after 30` passed.

### What didn't work

A local Python Markdown target check using `assert (p.parent/href).exists(), href` failed with `AssertionError: ../../../../../../packages/continuations/src/lower.ts`. The ticket index is five directories below the root. Corrected all three links and reran the check successfully.

### What I learned

The docmgr frontmatter checks and relative Markdown checks cover different failure modes.

### What was tricky to build

A complete change against main includes Mid, even though the final integration mostly changes the separate extension.

### What warrants a second pair of eyes

Review the scope of the shared pass exports and the posted verdict before integration.

### What should be done in the future

Use the PR for the final verdict. Glass changes are tracked in CTK-OS-005.

### Code review instructions

Compare `git diff b09a630 9ef4834 -- packages/mid packages/continuations os/courier` and review the two raw measurements.

### Technical details

The gate request was `npm run -s gate -- checkpoint --base b09a630 --detach`, r11942. The ticket follow-up changes only documentation.

## Step 4: Recover through delayed saves and overlapping channel lifetimes

The two review threads on [#129](https://github.com/go-go-golems/compiler-toolkit/pull/129) each described a different way to strand a running process. I reproduced both against `add866d` using the existing five-letter WebAssembly guest.

The home now keeps the request awaited by the most advanced checkpoint. Membership reconciliation also retires an activation as soon as its worker loses ownership of the node. Neither change adds a field to the wire or the decision format.

### Prompt Context

**User prompt (verbatim)**

> address code review issues on #129, open stacked glass PR and six-project ressearch PR (you can group them in one PR)

**Assistant interpretation** Fix both recovery cases on the original Courier branch before publishing the work based on it.

**Inferred user intent** Keep the base independently reviewable and demonstrate recovery through a real guest whose output exposes duplicate effects.

**Commit (code)** `97b8e71`

### What I did

Added two schedules to `os/courier/test/recovery.test.ts`, fixed the home, updated the operating assumptions and raised the Courier minimum from 104 to 106 per checks mode. The two new schedules account for the increase.

### Why

When B has printed, the last effect is 2, but the checkpoint can already wait for 3. Returning to image 2 now requires an answer the home has just discarded. Separately, a replacement on alpha makes the old channel obsolete even if its departure is still in flight.

### What worked

`cd os/courier && node --conditions=ctk-source test/recovery.test.ts` passed all eight cases after the changes. Both new runs finished with ABCDE. Repeating either the older or current save appended no decision. A deliberately injected older decision in the journal could not regress the recovered request. The replacement received generation 2 even after a late departure.

### What didn't work

Before the fix, `cd os/courier && node --conditions=ctk-source test/recovery.test.ts` returned six passes and two failures. Inspection raised `Error: recorded request differs`. The reconnect case failed at `assert.ok(h.work(fresh.node))` with `actual: null`.

### What I learned

The latest performed request and the request awaited by the saved state advance separately. Likewise, a scheduled node and the particular channel authorized to run its work have different lifetimes.

### What was tricky to build

Checking incoming saves alone misses a journal that already contains a delayed duplicate. Applying a park or save now derives the checkpoint from its existing request number and only advances it. A stale park cannot hand an older image to another node.

### What warrants a second pair of eyes

Verify that the previous owner cannot request another effect after a reconnect, that a repeated arrival for the same channel leaves it running, and that the old departure leaves the new membership intact.

### What should be done in the future

Keep the stack based on the repaired Courier branch and use the PR description to record the finished verdict.

### Code review instructions

Inspect `git show 97b8e71`. Follow `Home.waiting`, `Home.save` and `Home.apply`, then compare the scheduler's existing `accepts` rule with `Home.reconcile`.

### Technical details

Submitted `npm run -s gate -- test --base add866d --suites test/os/courier,typecheck/os/courier --detach` as r12055. Its 37 items cover the two architectures, both checks modes and the workspace type check. The shared compiler was unchanged by this revision.
