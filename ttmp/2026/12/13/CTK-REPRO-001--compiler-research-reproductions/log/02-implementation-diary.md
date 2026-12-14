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
