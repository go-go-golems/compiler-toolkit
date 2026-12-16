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
