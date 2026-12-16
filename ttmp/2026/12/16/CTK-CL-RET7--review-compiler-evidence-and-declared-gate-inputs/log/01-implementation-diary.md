---
Title: Implementation diary
Ticket: CTK-CL-RET7
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Trace declared test inputs from the Git tree through execution and evidence reuse.
LastUpdated: 2026-12-16T03:40:35.881382538-05:00
WhatFor: Prevent a changed ticket script from inheriting a result for the previous program.
WhenToUse: Review a Gate path rule or investigate stale compiler evidence.
---

# Implementation diary

## Step 1 — Verify when a compiler test can reuse another tree's result

A compiler diagnostic experiment reported the failure of an earlier SBCL invocation even after the script had been edited. I began with the job identities, then reproduced the same inconsistency in a temporary six-file repository. This study is a prerequisite for trustworthy historical replays on the Lisp roadmap.

### Prompt Context

**User request (verbatim)**

ok, the goal is to create an industrial-grade lisp compiler. continue following the roadmap and for whatever tickets ahead of you Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.

As you then go trough the tickets and work (in parallel subagents or serially), before you start a ticket, make sure to flesh out the design document in full with all the gained new knowledge, and then start working on them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

After each ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).

Do add some "retrospective" tickets in there that are used to assess and refactor and tighten up things and take a step back, to stay in line with building a powerful reusable toolkit, using common lisp as a pressure point to make the thing coherent, elegant, reusable, consistent, around a set of sound core components.

Leverage the fact that we can so easily define IRs and compiler passes and different approaches to be bold and not hesitate to run experiments and try different avenues.

 Commit and push the bsidian vault when done (go-go-parc vault).

**Continuation (verbatim)**

continue

### What I did

- Created a separate worktree at `8df03f6`. Read Gate's planner, input resolver, Git index and status paths. Compared the file-list predicate against both change matching and fingerprint changes.
- Used `gate wait --json` on five existing requests. Reduced the exported records to request, tree, suite, architecture, job, result and reuse mode. Recorded ticket path deltas from the actual submitted Git trees and checked them against the original suite definitions in a separate Gate test.
- Started a fresh 155-item replay of CL-017 under a distinct named configuration, r9302. It uses the same review declarations. CL-021 already ran its fresh baseline with an explicit digest in r9287.

### Why

A completed cached job and a shared running job have the same input-equivalence obligation. The fact that two scripts produced the same answer in a later run cannot establish that an old request executed the changed script.

### What worked

Baseline `04775fddda96fbc3` showed three mismatches in six controlled edits. The projection on `816dfddf2b771daf` found 23 mismatched reused items in r8755, zero in the candidate replay r8856 and all three in r9286. The fixture distinguishes script changes from an excluded file, notes and a second suite. The CLI variant `wait --json` preserved the originating job ID for cached and shared records.

### What didn't work

`npm ci --offline --no-fund --no-audit` failed with `Error: spawnSync /tmp/ctk-cl-ret7-evidence/node_modules/esbuild/bin/esbuild EPERM` in the sandbox. The identical offline install with the required execution permission succeeded, adding 40 packages. The first lineage command below returned `ConfigError: 87-review.local.ts: timing bench/timed: replace of a timing nobody declared` because I loaded a replacement in isolation. Registered the repository's real `50-campaigns.ts` before the review and reran the command. The two wait commands intentionally retrieved failed as well as successful verdicts. r8598 had the original sequence and descriptor failures. r9282 and r9286 record `cl/diagnostic-observe-sbcl/ok on uu: 0 passed, expected at least 1; 1 failed` from the same job, j9285. The saved console output retains the exact original verdicts. A source lookup for `tools/gate/src/config.ts` returned `No such file or directory`. The builder is in `tools/gate/config.ts`.

### What I learned

The enforced file copy uses `reads`. Earlier than that, `affected` and `treeIndex` discard a directory without asking the suite. The local configuration digest changes when the linked config file itself changes. It does not automatically cover other declared files.

### What was tricky to build

Several suites share one script. Merely rerunning a failed item would miss the 23 independently successful users whose old evidence was retained.

### What warrants a second pair of eyes

Review `sources/01-jobs.json` and confirm that a repeated job matches both family and architecture. Compare the source trees of reused jobs individually.

### What should be done in the future

Specify how an explicit input interacts with an inert directory, including status, negated globs, sorted file identity and deletion.

### Code review instructions

Start with `scripts/00-probe.mjs` and the four columns of `sources/00-probe.txt`. Then follow `01-project.py` and `01-lineage.mjs`.

### Technical details

```sh
git worktree add -b ctk-cl/ret7-evidence /tmp/ctk-cl-ret7-evidence 8df03f6
cd /tmp/ctk-cl-ret7-evidence
npm ci --offline --no-fund --no-audit && docmgr ticket create --ticket CTK-CL-RET7 --title "Review compiler evidence and declared Gate inputs" --topics frontend,testing && docmgr doc add --ticket CTK-CL-RET7 --doc-type design-doc --title "Preserving the identity of executable ticket inputs in Gate" && docmgr doc add --ticket CTK-CL-RET7 --doc-type log --title "Implementation diary" && mkdir -p ttmp/2026/12/16/CTK-CL-RET7--review-compiler-evidence-and-declared-gate-inputs/gate/ && test -f ttmp/2026/12/16/CTK-CL-RET7--review-compiler-evidence-and-declared-gate-inputs/design-doc/01-preserving-the-identity-of-executable-ticket-inputs-in-gate.md
docmgr task add --ticket CTK-CL-RET7 --text 'Reproduce the mismatch with two Git snapshots and inspect prior Common Lisp evidence' && docmgr task add --ticket CTK-CL-RET7 --text 'Specify one selection and fingerprint rule with exclusions, scope and cost' && docmgr task add --ticket CTK-CL-RET7 --text 'Fix Gate at the client input boundary with regression tests and documentation' && docmgr task add --ticket CTK-CL-RET7 --text 'Verify the changed client on declared suites and both hosts, requalify affected Lisp cases' && docmgr task add --ticket CTK-CL-RET7 --text 'Publish the retrospective, evidence and release advice'
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-RET7--review-compiler-evidence-and-declared-gate-inputs/gate/50-proof.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --also cl/proof-identity --suites cl/proof-identity; npm run -s gate -- unlink 50-proof.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r8856 r9282 r9286 --json /tmp/ctk-cl-ret7-evidence-ledger.json
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r8598 r8755 --json /tmp/ctk-cl-ret7-evidence-earlier.json
python3 ttmp/2026/12/16/CTK-CL-RET7--review-compiler-evidence-and-declared-gate-inputs/scripts/01-project.py /tmp/ctk-cl-ret7-evidence-{earlier,ledger}.json >ttmp/2026/12/16/CTK-CL-RET7--review-compiler-evidence-and-declared-gate-inputs/sources/01-projection.txt
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-RET7--review-compiler-evidence-and-declared-gate-inputs/gate/51-lineage.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --also cl/proof-lineage --suites cl/proof-lineage; npm run -s gate -- unlink 51-lineage.local.ts
```

## Step 2 — Define agreement between copied, selected and hashed files

The baseline landed as `9f48efc`. I wrote the implementation guide before changing the gate client and uploaded it to the requested reMarkable folder. I then checked the cloud listing.

### Prompt Context

Continuing the request in Step 1.

### What I did

Resolved six source references with docmgr, documented the initial experiment and request audit, specified ordered input matching for inert subtrees and accounted for the status command. Specified a new digest label so deletion cannot recreate a key from the omitted-input implementation.

### Why

Fixing hashing without repairing change selection would leave inconsistent planning. Fixing only planning would still allow a shared old job to supply the answer.

### What worked

Docmgr doctor passed. The reMarkable cloud list included `CTK-CL-RET7 Preserving the identity of compiler test inputs`.

### What didn't work

During cross-worktree review `rg '^Title|^Summary|^WhatFor' ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/design-doc/01-choosing-a-native-compilation-unit-and-measuring-repeated-compiler-work.md` in this worktree returned `No such file or directory`. RET6 lives on a sibling branch at this point. The same inspection succeeded from `/tmp/ctk-cl-ret6-units`.

### What I learned

The executor already uses the correct positive and negative selectors for enforced work. The fix belongs at the common Git input and path-selection boundary.

### What was tricky to build

The status display counts a close tree as an earlier proof. The same input membership rule must guard that shortcut.

### What warrants a second pair of eyes

Ensure the npm synthetic file and ordinary non-inert workspace semantics are unchanged. Check the old-format deletion case.

### What should be done in the future

Implement the index, matcher and status changes, and exercise a temporary Git repository, both workers and the interrupted historical replay.

### Code review instructions

Review sections 3 and 4 of the design against the actual membership functions in tools/gate/inputs.ts.

### Technical details

```sh
docmgr task check --ticket CTK-CL-RET7 --id 5y7u && docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-RET7--review-compiler-evidence-and-declared-gate-inputs/design-doc/01-preserving-the-identity-of-executable-ticket-inputs-in-gate.md --file-note "tools/gate/inputs.ts:Resolved inputs, inclusion, execution copy and fingerprint" --file-note "tools/gate/select.ts:Reachability and workspace ownership" --file-note "tools/gate/cache.ts:Git tree records" --file-note "tools/gate/src/inputs.ts:Client fingerprint assembly" --file-note "tools/gate/src/cli.ts:Attribution of nearby verdicts" --file-note "tools/gate/test/toy.test.ts:End-to-end request reuse and nearby status" && docmgr doctor --ticket CTK-CL-RET7
remarquee upload bundle /tmp/ctk-cl-ret7-evidence/ttmp/2026/12/16/CTK-CL-RET7--review-compiler-evidence-and-declared-gate-inputs/design-doc/01-preserving-the-identity-of-executable-ticket-inputs-in-gate.md --name "CTK-CL-RET7 Preserving the identity of compiler test inputs" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
remarquee cloud ls /ai/2026/12/16/Compiler-Toolkit/Common-Lisp | grep RET7
```

## Step 3 — Carry explicit membership through selection, input hashing and status

After the design and its pre-implementation upload in `cedf545`, I changed Gate at the submitting client. The implementation, contract, local regression checks and measured before/after fixture are together in `e9d46aa`.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Removed the inert-prefix exclusion from `treeIndex`. Resolve an ordered path reader once per family search. Use it for manifest assembly, copy and path matching.
- Preserve otherwise inert changes for explicit matches without promoting a note to a workspace edit. Consult installed declarations before accepting neighbouring results in `status --head`. Include explicit paths in the existing broad exception for unenforced jobs.
- Moved job input identity to `ctk-inputs/6`. Added real Git and toy CLI cases and updated the Gate manual, configuration reference and README.

### Why

A key cannot include what the Git index has already discarded. An explicit inclusion can also be removed or deleted. A key computed by the older code may omit the file in both states, so it cannot be trusted after the repair.

### What worked

The [controlled six-row edit matrix](../sources/02-fixed.txt) had zero disagreements after three before. Typechecking and the Gate unit plan passed on `eb4d47661b6bca30`. The checkpoint in a fresh worktree passed all 30 items on uu, request `r9514`, tree `8b2d0389d3e733a9`. Both runs reported 287 tests passed and five skipped. See the [focused log](../sources/02-relevant.txt).

### What didn't work

No failed commands in this step.

### What I learned

The worktree comparison needs an independent decision. It does not call the job fingerprinter. Changing the version would never have fixed that status display.

### What was tricky to build

The input reader must still accept ordinary non-inert files for unenforced jobs. The excluded paths under inert directories retain ordered declaration semantics.

### What warrants a second pair of eyes

Inspect deletions and the distinction between an edit that matches a single path rule and an edit that should select everything downstream of a workspace. Check the status approximation against a loaded ticket definition.

### What should be done in the future

Exercise two actual Gate workers without altering the service or flushing old results.

### Code review instructions

Compare `tools/gate/inputs.ts` with `cache.ts`, then read `select.ts`, `src/cli.ts` and the new tests. Open `00-probe.txt` next to `02-fixed.txt`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-RET7--review-compiler-evidence-and-declared-gate-inputs/gate/50-proof.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --also cl/proof-identity,typecheck/tools/gate --suites cl/proof-identity,typecheck/tools/gate; npm run -s gate -- unlink 50-proof.local.ts
npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites typecheck/tools/gate,test/tools/gate
git worktree add -b ctk-cl/ret7-checkpoint /tmp/ctk-cl-ret7-checkpoint e9d46aa && cd /tmp/ctk-cl-ret7-checkpoint && npm ci --offline --no-fund --no-audit
npm run -s gate -- plan checkpoint --base 8df03f6 && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 8df03f6 --no-supersede
```

## Step 4 — Verify two actual executions and one legitimate reuse on each host

I repeated the experiment against the running service. The configuration and client stayed fixed while two same-size versions of the driver and an unrelated note changed the three submitted trees.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Recorded `r9511`, `r9519` and `r9522` in their original JSON, and collected the last output from each architecture.
- Joined request ledger, runner identity and the observed token with `03-edits.py`. Recomputed the earlier study from saved tree projections after the change.
- Verified the independent 155-item CL-017 rerun, `r9302`, and the CL-021 replacement study and 372-item checkpoint, `r9476`. The 20 reused CL-018 items had no differing ticket input.

### Why

Fresh execution after every change could conceal an overbroad invalidation. A note-only control distinguishes correct sharing from always rerunning a family.

### What worked

The x64 worker moved from `j9512` to `j9520` and the ARM worker from `j9513` to `j9521`. Both printed `other` after the change. Both new job IDs were reused after editing a note. The retrospective still detects 23 mismatches in `r8755` and three in `r9286`.

### What didn't work

No failed commands in this step.

### What I learned

An unchanged server can accept corrected job identifiers from an updated client. An older submitter can still create incomplete identifiers in its own key space.

### What was tricky to build

The note-only request also contains the previous two reports. Neither their contents nor the note is declared as a reader input.

### What warrants a second pair of eyes

Confirm the job directory as well as the token. A verdict only says a driver exited successfully.

### What should be done in the future

Publish the results and give compiler reviewers a procedure to audit other receipts when they have the underlying trees.

### Code review instructions

Reproduce from the repository root using `02-edit.sh`, then run `03-edits.py`. Compare the saved six-line join with the three request ledgers. This is a real remote experiment. The archived join itself needs no host.

### Technical details

```sh
bash ttmp/2026/12/16/CTK-CL-RET7--review-compiler-evidence-and-declared-gate-inputs/scripts/02-edit.sh
python3 ttmp/2026/12/16/CTK-CL-RET7--review-compiler-evidence-and-declared-gate-inputs/scripts/03-edits.py >ttmp/2026/12/16/CTK-CL-RET7--review-compiler-evidence-and-declared-gate-inputs/sources/03-edits.txt && cat ttmp/2026/12/16/CTK-CL-RET7--review-compiler-evidence-and-declared-gate-inputs/sources/03-edits.txt
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-RET7--review-compiler-evidence-and-declared-gate-inputs/gate/51-lineage.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 8df03f6 --no-supersede --also cl/proof-lineage --suites cl/proof-lineage; npm run -s gate -- unlink 51-lineage.local.ts
docmgr task check --ticket CTK-CL-RET7 --id 1lg1,hfv8 && docmgr doctor --ticket CTK-CL-RET7 --stale-after 30
```

## Step 5 — Deliver the verified guide and trace the observation to the remote vault

The execution ledger, auditor and corrected guide are committed as `ffd535f`. The full technical report [When a compiler test result belongs to another program](https://github.com/go-go-golems/go-go-parc/blob/main/Projects/2026/12/16/PROJECT%20REPORT%20-%20CTK-CL-RET7%20-%20When%20a%20compiler%20test%20result%20belongs%20to%20another%20program.md) is now published.

### Prompt Context

Continuing the request in Step 1.

### What I did

Uploaded the expanded PDF and checked its title in the remote Common Lisp library. Wrote a 3,880-word chapter on the path rule, deletion, historical reconstruction and two-host test. Committed just that article in go-go-parc and compared the pushed commit with the remote main reference.

### Why

The evidence needed by a reviewer includes a way to reproduce an attribution error even if the two program versions both exit successfully.

### What worked

Both vault references were `08861c141b74a1ea0f75eb4aea88cfefd1f11d27` when published. The guide appeared in the device folder alongside the initial design.

### What didn't work

No failed commands in this step.

### What I learned

The historical and live audits answer different questions. Preserve their input snapshots independently.

### What was tricky to build

Keep the submitting-client change and deployment of shared services separate. No service restart was necessary for the observed experiment.

### What warrants a second pair of eyes

When reviewing old releases, check dependency ownership before invalidating a reported result. The study looked at five actual requests.

### What should be done in the future

Use the corrected client to qualify the integrated Lisp branch. Track remaining infrastructure limits in the guide.

### Code review instructions

Open `sources/03-edits.txt` and the last two chapters of the guide, then run the commands in the vault report against the ticket directory.

### Technical details

```sh
remarquee upload bundle /tmp/ctk-cl-ret7-evidence/ttmp/2026/12/16/CTK-CL-RET7--review-compiler-evidence-and-declared-gate-inputs/design-doc/01-preserving-the-identity-of-executable-ticket-inputs-in-gate.md --name "CTK-CL-RET7 Which inputs a Gate result proves - verified guide" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
remarquee cloud ls /ai/2026/12/16/Compiler-Toolkit/Common-Lisp | grep RET7
test ! -e '../go-go-parc/Projects/2026/12/16/PROJECT REPORT - CTK-CL-RET7 - When a compiler test result belongs to another program.md' && test -z "$(git -C ../go-go-parc log --oneline origin/main..HEAD)" && mkdir -p '../go-go-parc/Projects/2026/12/16' && mv ttmp/2026/12/16/CTK-CL-RET7--review-compiler-evidence-and-declared-gate-inputs/sources/article.md '../go-go-parc/Projects/2026/12/16/PROJECT REPORT - CTK-CL-RET7 - When a compiler test result belongs to another program.md' && git -C ../go-go-parc add -- 'Projects/2026/12/16/PROJECT REPORT - CTK-CL-RET7 - When a compiler test result belongs to another program.md' && git -C ../go-go-parc diff --cached --check -- 'Projects/2026/12/16/PROJECT REPORT - CTK-CL-RET7 - When a compiler test result belongs to another program.md' && git -C ../go-go-parc commit -m 'Trace compiler test results to declared Gate inputs and the jobs that ran them' -- 'Projects/2026/12/16/PROJECT REPORT - CTK-CL-RET7 - When a compiler test result belongs to another program.md' && git -C ../go-go-parc push origin main && git -C ../go-go-parc rev-parse HEAD && git -C ../go-go-parc ls-remote origin refs/heads/main
docmgr task check --ticket CTK-CL-RET7 --id upja && docmgr doc relate --ticket CTK-CL-RET7 --file-note "tools/gate/cache.ts:Index the complete Git tree" --file-note "tools/gate/inputs.ts:Resolve one declaration for selection, copy and hashing" --file-note "tools/gate/select.ts:Retain individually declared ticket inputs" --file-note "tools/gate/src/cli.ts:Recognize which nearby proofs can still apply" --file-note "tools/gate/test/cache.test.ts:Regressions for additions, edits, exclusions and deletion" && docmgr ticket close --ticket CTK-CL-RET7 --changelog-entry "Client e9d46aa verified at ffd535f. Passed r9514, observed independent changed driver executions and accurate note-only reuse. CL017 replay r9302 passed all 155. Published verified guide and vault chapter 08861c1." && docmgr doctor --ticket CTK-CL-RET7 --stale-after 30
```
