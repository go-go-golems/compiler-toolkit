---
Title: Implementation diary
Ticket: CTK-REPRO-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T21:02:41.805971176-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1 — Isolate the six efforts

I opened an integration branch and five work branches from the reviewed design commit. The parent will collect comparisons.

### Prompt Context

> then implement all 6 (in parallel i guess? in worktrees or so?), telling them to ccommit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) and when finished,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Implement Compiler research reproductions and record reproducible evidence.

**Inferred user intent** Evaluate the toolkit on actual compiler architectures.

### What I did

Created separate worktrees and assigned Scheme, miniKanren and e-graphs to parallel workers.

### Why

Isolate concurrent edits to the npm lock and suite table.

### What worked

Commit 532e962 contains all six guides and the cloud confirmed all six uploads.

### What didn’t work

The single update command hit `Argument list too long (os error 7)`. Per-guide writes succeeded. `python3 scripts/02-verify.py` under the ticket path first gave `AssertionError` for an escaped character, then for vertical arrows and a missing Halide source reference. Fixed the script and reference.

### What I learned

The branches can use a common merge base.

### What was tricky to build

I compared the drafted tickets with the integration copy before moving only those drafts out of the shared checkout.

### What warrants a second pair of eyes

Review lockfile regeneration.

### What should be done in the future

Collect live results for each design.

### Code review instructions

See scripts/02-verify.py and sources/remarkable.txt.

### Technical details

Base commit `532e962`. CTK-REPRO-001 on `ctk-repro/integration`.

## Step 2 — Integrate five workspace routes and measure invalidation

I combined the five study worktrees, regenerated Gate planning data and exercised each public stage graph on a cold read, unchanged read and edited input.

### Prompt Context

See Step 1 for the user request.

**Assistant interpretation** Implement Compiler research reproductions and record reproducible evidence.

**Inferred user intent** Evaluate the toolkit on actual compiler architectures.

### What I did

Merged through d3cdf20. `npm install --offline --ignore-scripts --no-audit --no-fund` preserved the merged lock. `npm run -w tools/gate plans:update` regenerated 19 cases and 162 families. The combined test r5606 has 183 items, and Gate --here covers 55 focused x64 items.

### Why

This checks whether incremental compilation works across distinct internal representations without inventing a shared protocol.

### What worked

The parent replay found no extra stage computations on identical reads. Swapping symbol columns changed three stages, invalidating L2 reran two, an open branch changed two, a schedule change reran one and a zero match budget changed two.

### What didn’t work

`git merge --no-edit --no-stat ctk-repro/egraph` gave `CONFLICT (content): Merge conflict in .gate.d/10-suites-packages.ts`. Both new rows belonged there. I preserved both and regenerated the fixtures. A sed substitution for each of the two ticket indexes gave `sed: -e expression #1, char 86: unknown option to `s'` after the application docs were written. I will use literal replacements for the index updates.

### What I learned

The type of a stage result can differ radically without changing how clients request it. The call to lower Scheme occurs outside its stage graph.

### What was tricky to build

The four new workspace manifests cause Gate to plan a much larger run. By regenerating the single shared plans.json after merging, I avoided conflicting snapshots.

### What warrants a second pair of eyes

Review the 900 added lines in the recorded planner output against the four new workspace registrations.

### What should be done in the future

Record the integrated reference evidence and publish the vault analysis.

### Code review instructions

Run `node --conditions=ctk-source ttmp/2026/12/13/CTK-REPRO-001--compiler-research-reproductions/scripts/04-replay.mjs` and inspect sources/replay.json.

### Technical details

Base commit `532e962`. CTK-REPRO-001 on `ctk-repro/integration`.

## Step 3 — Separate local timing failures from semantic checks

I merged documentation through 64fa475 and checked all six tickets. The combined parent experiment is in 47d9de7.

### Prompt Context

See Step 1 for the user request.

**Assistant interpretation** Implement Compiler research reproductions and record reproducible evidence.

**Inferred user intent** Evaluate the toolkit on actual compiler architectures.

### What I did

Merged 3dfb0b1, 523e1de and 070285a. Inspected the 70-demand full checkpoint plan and submitted `npm run -s gate -- checkpoint --base 532e962 --suites test/apps/automata,typecheck/apps/automata,test/apps/egraph,typecheck/apps/egraph,test/apps/halide,typecheck/apps/halide,test/apps/minikanren,typecheck/apps/minikanren,test/apps/scheme,typecheck/apps/scheme,test/tools/gate,typecheck/tools/gate` as r5663. Kept the unrestricted working test r5606. Checked the report against scripts and measured data.

### Why

The additional applications change workspace discovery. The full test exercises unrelated dependencies, while the focused checkpoint covers every changed application and Gate.

### What worked

The isolated rerun `npm run -s gate -- test --base 532e962 --suites test/tools/gate --here` passed 29 of 29 items with 285 tests passing and five skipped. All five applications and all six typechecks passed in the combined local request. Six diagrams parsed with Mermaid and all six docmgr doctor checks passed.

### What didn’t work

`npm run -s gate -- test --base 532e962 --suites test/apps/automata,typecheck/apps/automata,test/apps/egraph,typecheck/apps/egraph,test/apps/halide,typecheck/apps/halide,test/apps/minikanren,typecheck/apps/minikanren,test/apps/scheme,typecheck/apps/scheme,test/tools/gate,typecheck/tools/gate --here` ended with 53 passes and two failures. The exact assertions were `AssertionError [ERR_ASSERTION]: cpu 920 ms` at remote.test.ts:294 and `AssertionError [ERR_ASSERTION]: 1296 ms` at scheduler.test.ts:638. No threshold changed. The first `npm run -s gate -- plan checkpoint --base 532e962` failed with `error: unable to create temporary file: Read-only file system` while indexing a snapshot. Retrying with repository access worked. `npm install --prefix /tmp/ctk-repro-md --offline --no-fund --no-audit --ignore-scripts mermaid@11.17.2 jsdom@24.1.3` returned `npm error code ENOTCACHED`. I removed --offline in the scratch directory.

### What I learned

The shared Arm job j5608 waited 852,142 ms for 776 ms of execution. The measurements of queue time explain a long feedback interval without implicating the automata implementation.

### What was tricky to build

One physical job can serve several requests. The ledger query retains the job ID to expose duplicates.

### What warrants a second pair of eyes

The measurement table in section 6 counts 11 inputs where the input cost exceeds extraction. Check the TSV by tab-separated fields.

### What should be done in the future

Inspect the complete ledger before publication.

### Code review instructions

Start with scripts/04-replay.mjs, scripts/05-diagrams.mjs and scripts/06-jobs.sql. The report is under reference/.

### Technical details

Base commit `532e962`. CTK-REPRO-001 on `ctk-repro/integration`.

## Step 4 — Exercise a second client or workload in every application

> don't skimp on proper implementations either, btw, we don't want to just do toy studies.

> could eac example benefit from more testing, how many shortcuts did you take / what do you know needs to still be addressed?

I identified five material scope limits and kept the original experiments for comparison. Each compiler now has a workload exposing information the first one could not observe.

### Prompt Context

See Step 1 for the user request.

**Assistant interpretation** Implement Compiler research reproductions and record reproducible evidence.

**Inferred user intent** Evaluate the toolkit on actual compiler architectures.

### What I did

Merged the second set of changes and ran `npm run -w tools/gate plans:update`, then `node --conditions=ctk-source ttmp/2026/12/13/CTK-REPRO-001--compiler-research-reproductions/scripts/04-replay.mjs`. New relational counters and a weight stage did not change any prior outcome. Submitted `npm run -s gate -- checkpoint --base 532e962 --suites test/apps/automata,typecheck/apps/automata,test/apps/egraph,typecheck/apps/egraph,test/apps/halide,typecheck/apps/halide,test/apps/minikanren,typecheck/apps/minikanren,test/apps/scheme,typecheck/apps/scheme,test/tools/gate,typecheck/tools/gate` as r5676. Added a focused Scheme run through local Gate while the shared machines are busy.

### Why

The first algebra comparison ended in a tie, a single box sum did not prove algorithm independence and a membership-only quotient could lose token priority. The full Chibi program warranted targeted state tests. Groundness also needed to guide a physical plan.

### What worked

The first broad test r5606 passed 183 items in 36:13. Checkpoint r5663 passed 75 items in 14:13. Local checks passed 9 automata, 7 image, 31 relational and 16 equality cases per mode. Racket and Python agreed with the complete 36,808 schedules. Equality extraction improved on the stronger grouping control for 18 of 126 supports.

### What didn’t work

The new Halide test initially returned `src/algorithm.ts(37,9): error TS2322` from `npm run -s gate -- test --base 532e962 --suites test/apps/halide,typecheck/apps/halide --here`. Using Expr[] fixed the inferred two-operation union. Two local document editing helpers stopped with `SyntaxError: missing ) after argument list` and `TypeError: text is not a function`. I corrected the quoting and renamed a parameter hiding the output function, then checked the inserted headings to prevent duplicate sections.

### What I learned

The second algebra study demonstrates that cost can be changed without repeating search. With the initial equation set, the best greedy sequence still ties equality extraction.

### What was tricky to build

I retained the first run IDs and added r5676 for the expanded checkpoint because the older runs prove a different tree. Regenerating the planner snapshot changed no file after the count updates.

### What warrants a second pair of eyes

Review the difference between the original arithmetic corpus and the bilinear control. The first has an external egg comparison. The second uses a separate partition recurrence. Neither implies a speedup.

### What should be done in the future

Consider each next experiment in the second index matrix separately. No API has been added to packages/toolkit.

### Code review instructions

Read 0bd2c03, 5fe6d7b, a10fcde, e9771a7, 78446f8, c970789 and 41e4ecc by application. See 6b9ca84 for the enforced counts, and 3b45308 for the first project report.

### Technical details

Base commit `532e962`. CTK-REPRO-001 on `ctk-repro/integration`.

## Step 5 — Publish the reproducible technical report

I merged the measured Scheme evidence from 067b671 and added the results to the report in d0e4222. The corresponding vault commit is ae5ca7447c5bdb5f8e591c87ffabf6c4ede751c3.

### Prompt Context

See Step 1 for the user request.

**Assistant interpretation** Implement Compiler research reproductions and record reproducible evidence.

**Inferred user intent** Evaluate the toolkit on actual compiler architectures.

### What I did

Ran scripts/02-verify.py on all six tickets and scripts/05-diagrams.mjs with Mermaid 11 and jsdom 24. Generated the note with scripts/07-vault.py, compared its body to the docmgr report and checked the scoped git diff. Pushed `git push origin ae5ca7447c5bdb5f8e591c87ffabf6c4ede751c3:refs/heads/main`.

### Why

The user requested a textbook-style technical deep dive and an actual push to go-go-parc. A single source for the text keeps both copies consistent.

### What worked

I confirmed identical Markdown bodies, six ticket identifiers, an existing wiki link destination and six parsed Mermaid diagrams. `git ls-remote --heads origin main` returned ae5ca7447c5bdb5f8e591c87ffabf6c4ede751c3 immediately after publication. The vault diff from 89f8f1f contains one file.

### What didn’t work

The timed run waited about 51 minutes and ran for 83 seconds. There was no failure. The host calibration and differing signs of the two paired compilation results preclude a stable speed claim. The final Arm Scheme job was still queued at publication, so the report points to the ticket and request r5676 for the final shared verdict.

### What I learned

The 27 generated effect triples, escaping sibling closures and continuation re-entry passed through both local Scheme routes. `npm run -s gate -- test --base 532e962 --suites test/apps/scheme,typecheck/apps/scheme --here` returned 13 passing items with 83 tests per mode on 053911d93f0bb04b.

### What was tricky to build

Other vault reports were being committed concurrently. I checked the branch and its upstream, staged and committed only the intended path and pushed by exact object ID.

### What warrants a second pair of eyes

Review the distinction between the complete counts in r5606 for the original revision and the selected suites in r5676 for the expanded implementation.

### What should be done in the future

Use independent reservations and enough repeats to estimate variability before adopting a performance conclusion.

### Code review instructions

Compare scripts/07-vault.py with the reference frontmatter and `git show ae5ca74` in go-go-parc. See the Scheme ticket for raw samples, calibration and the paired measurement procedure.

### Technical details

Base commit `532e962`. CTK-REPRO-001 on `ctk-repro/integration`.

## Step 6 — Verify both architectures and close the measurements

The final expanded checkpoint passed after 64:42. I linked it from every ticket and pushed the verified result paragraph to the vault.

### Prompt Context

See Step 1 for the user request.

**Assistant interpretation** Implement Compiler research reproductions and record reproducible evidence.

**Inferred user intent** Evaluate the toolkit on actual compiler architectures.

### What I did

Saved the verdict summaries from Gate and the query result. Linked each child to the parent verification record. Updated the vault note in commit 90501bc after the original publication ae5ca74. No compiler repository push or merge to main was performed.

### Why

The published result must distinguish the 183-item baseline from the 95-item focused checkpoint and explain the long delay.

### What worked

All 95 required items passed, 94 run and one already proven. The applications passed 146 tests per mode on each architecture. Gate passed 285 with five skips. All six typechecks passed. `git ls-remote --heads origin main` in the vault confirmed 90501bc6a16725f6f066b49d1a600b4773c6a847.

### What didn’t work

No failure in the expanded checkpoint. The Arm estimate remained near four minutes after other scheduled jobs exceeded their estimates.

### What I learned

Last job j5684 spent 3,702,793 ms queued and 179,755 ms running. Timing job j5654 separately spent 3,038,302 ms queued and 88,771 ms running. The 83 s timed region is inside this latter interval.

### What was tricky to build

Other vault work was active. Pushing the specific report commit ensured only the intended change was delivered. `git show` piped into `cmp` verified the published Markdown.

### What warrants a second pair of eyes

Check the request scope in sources/gate-r5676.txt before comparing the overall counts to r5606.

### What should be done in the future

The future experiments in the report and ticket index identify what remains outside each supported domain.

### Code review instructions

Read the checkpoint receipt, compare scripts/06-jobs.sql with sources/jobs.txt and inspect the application tests at 6b9ca84. The report source and vault have different metadata and the same body.

### Technical details

Base commit `532e962`. CTK-REPRO-001 on `ctk-repro/integration`.

## Step 7 — Rebase and review compiler boundaries

I saved the tested tip at `ctk-repro/pre-review` and replayed 35 non-merge commits onto `30aa102`. The tree at `a3693db` matched the output of `git merge-tree --write-tree origin/main ctk-repro/pre-review`. This kept every implementation checkpoint and removed the worktree integration merges from the PR.

### Prompt Context

> ok, do 1. then open PR and wait for review and then merge if good or issues negligible.
>
> then how do you suggest approaching 2 and 3?

**Assistant interpretation** Review the five compilers against current main, run the reached suites and merge after review if clear.

**Inferred user intent** Land a verified baseline before choosing the next application and toolkit changes.

### What I did

Inspected the stage and output contracts in all five applications. Preserved proven operator bindings and added cross-engine coverage in `9e689f1`. Validated scan tables in `eb0569a`. Made filter coefficients an editable input in `6666080`.

### Why

The new Scheme planner treats an operator read in an initializer as an escape. Freezing every callee defeated its direct calls. Delaying every read instead would change the value of a mutable operator when an operand writes it. Reusing `planCalls` keeps the binding analysis in one place.

### What worked

The [probe](../scripts/08-integration.mjs) now finds 258 targets, 49 omitted bindings and 5,709 Mid values on each route. Filter placement redoes planning. A changed filter kernel redoes the algorithm, bounds and plan. Changing arithmetic weights redoes only extraction.

### What didn’t work

`git rebase --no-rebase-merges origin/main` stopped at `f4ab500` with `CONFLICT (content): Merge conflict in .gate.d/10-suites-packages.ts`. I verified Git's recorded resolution kept both registrations and resumed with `git add .gate.d/10-suites-packages.ts` and `git -c core.editor=true rebase --continue`. Before the fix the checked loop had zero targets and 11,413 values. A two-column fact table containing a one-element tuple yielded `[ [ undefined ] ]`. The compiler now checks arity and atomic fields once per referenced table.

### What I learned

Both routes passed all Chibi observations before the fix despite producing 240,538 and 243,405 values on the rebased tree. Correct answers can coexist with a major change in call selection.

### What was tricky to build

Preserve the identity of the proven binding while evaluating every argument exactly once. The regression combines a lifted recursive call and a mutable operator, then runs through Mid, Wasm and native re-entry.

### What warrants a second pair of eyes

The extra planner traversal costs work. Check the paired measurement separately from the Chibi correctness results. Review output-aware partition refinement and the e-graph matcher's use of class identities before extracting any new generic matching helpers.

### What should be done in the future

Try a filter with two consumers and fair suspended search over recursive relations. Use measured limitations to propose shared operations where both clients agree.

### Code review instructions

Inspect `apps/scheme/src/nanopass/passes.ts`, `apps/scheme/test/engines.test.ts`, `apps/minikanren/src/compile.ts` and `apps/halide/src/index.ts`. Run `node --conditions=ctk-source ttmp/2026/12/13/CTK-REPRO-001--compiler-research-reproductions/scripts/08-integration.mjs`.

### Technical details

`npm run -s gate -- plan checkpoint --base origin/main` reached 70 demands because the workspace list changed. Checkpoint r5697 includes every suite in that plan. The original reports and diaries keep their pre-rebase identifiers.

## Step 8 — Verify the integration changes and measure Chibi again

### Prompt Context

See Step 7 for the original request.

### Evidence and commits

After `9e689f1`, `eb0569a` and `6666080`, I ran `npm run -s gate -- test --base 30aa102 --suites test/apps/scheme,typecheck/apps/scheme,test/apps/minikanren,typecheck/apps/minikanren,test/apps/halide,typecheck/apps/halide --here`. The [receipt](../sources/review-focused.txt) records all 25 items passing on tree `e23f93ff73ec45df`. Both modes ran 92 Scheme, 32 miniKanren and 8 Halide tests. I replayed the five graphs and stored the observed dependencies in [replay-after-main.json](../sources/replay-after-main.json).

### Noteworthy decisions and limitations

I submitted checkpoint `r5697` before linking the ticket's measurement family. With the Nanopass Gate file linked I ran `tools/bench/uu.sh scheme-np-6666080` and unlinked the file after timing. Request `r5738` passed. Each of four fresh processes observed 1,240 events. Compilation took 735.3 and 1161.6 ms longer with checked passes. Invocation and observation took 1557.3 and 1287.2 ms less. The short sample and direct compile variation limit the inference. Keep the default compiler unchanged.

### Remaining requirements and next action

Check the broad verdict for all 70 demands, with particular attention to the Gate fixture and the new workspaces on Arm. Review the PR feedback against the code and confirm the merged revision on main.

### Documentation verification

`python3 ttmp/2026/12/13/CTK-REPRO-001--compiler-research-reproductions/scripts/02-verify.py` treated a section fragment as part of a filename and reported `AssertionError: (PosixPath('/tmp/ctk-repro-integration/ttmp/2026/12/13/CTK-REPRO-001--compiler-research-reproductions/index.md'), '../CTK-NANOPASS-001--nanopass-scheme-compilation/index.md#review-after-the-scheme-call-planner-landed')`. I linked the raw measurements directly so readers can check the arithmetic.

The corrected links, source references, metadata and all six `docmgr doctor` checks passed on rerun.

## Step 9 — Integrate the moving collector from main

### Prompt Context

See Step 7. The user authorized merging after review with no serious issues.

### Evidence and commits

Published `66485c0` in [PR 115](https://github.com/go-go-golems/compiler-toolkit/pull/115). The [automatic review](https://github.com/go-go-golems/compiler-toolkit/pull/115#issuecomment-7687454565) completed on that head with no findings. While the original checkpoint was running, main advanced through PRs 116–118 to `d13863c`. The new Scheme lowering accepts `HeapOptions`.

### What changed and why

`git merge --no-commit origin/main` reported `CONFLICT (content): Merge conflict in apps/scheme/src/index.ts`. In `2b309e6` I kept the common `emit` helper and passed heap options from both compiler entry points to the single call to `lower`. The heap configuration affects emission, so it does not belong in the form or L0–L3 nodes. Merging main into the published branch kept the reviewed commits reachable.

### Code review instructions

Review the two calls to `emit` in `apps/scheme/src/index.ts` and the pressure test in `apps/scheme/test/heap.test.ts`. The latter uses the same 4,096 iterations and 512-byte heap as main, invokes the program twice and checks copying, reclaiming and actual memory use. Passing default options by mistake would not trigger the same collections. Seven new tests from main plus the second compiler's pressure case raise the expected Scheme total from 92 to 100 per mode.

### Remaining requirements

A fresh plan with `--base origin/main` selected precisely the same suites. Submit them against the merged source and remeasure with the new collector. The prior verdict and timing cannot establish the final result.

### Verification after integration

Gate replaced `r5697` with `r5753` on tree `1f219ba2018fa2e7` with 1,000 items. Timing `r5761` passed all four Chibi runs on uu with `tools/bench/uu.sh scheme-np-2b309e6`. Each observed 1,240 events using 524,288 bytes of linear memory. Checked compilation took 570.1 and 398.6 ms longer. Execution with observation took 1208.8 and 325.9 ms more, reversing the earlier direction. The [loop probe](../sources/integration-gc.json) preserved 258 targets and 49 omissions for each path. Mid value counts increased to 8,629 on both paths. The timing link was removed.
