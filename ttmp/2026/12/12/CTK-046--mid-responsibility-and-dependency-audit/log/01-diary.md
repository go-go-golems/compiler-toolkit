---
Title: Diary
Ticket: CTK-046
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
LastUpdated: 2026-12-12T15:31:43.910237474-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Define a measurable audit

I opened the five related tickets and scoped an audit of the compiler rather than changing its implementation. I pinned the current branch and local main separately because their Mid implementations differ.

### Prompt Context

**User prompts (verbatim)**

> wich underlying IR (mid?)
>
> Would this benefit other frontends / uses of mid as well? What's your take on the current state of mid, has it grown too complex and too "god-class" where every change in a frontend / backend / other IR somehow also changes mid, thus adding cross concern complexity?

> ok, can you write a vault report about all this investigating about mid and compiler toolkit as a whole, first?

> actually, do 046 first, and then write the vault report, since that's basically the same. Create tickets, and if you have already all the information to write a design document, then do so, but if you think it would benefit to do some of the analysis and other work before, then do that.
>
> commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> Then do 046, writing a detailed document and analysis in the ticket, and when done also write a full vault report about it, then tell me what would be next, reasonably concisely.

> and then stop

**Assistant interpretation** I opened the five related tickets and scoped an audit of the compiler rather than changing its implementation. I pinned the current branch and local main separately because their Mid implementations differ.

**Inferred user intent** Identify evidence for changing CTK's boundaries before investing in shared abstractions.

### What I did

I checked branch and ticket availability and created the ticket, task, design and log with docmgr. I started from `packages/mid/src/index.ts`.

### Why

Map ownership and actual change coupling at two revisions, then publish the evidence and recommendations.

### What worked

A Node import probe with registerHooks recorded 38 Mid files and 241 entries in Mid.ops on this branch. This is a load observation, not an estimate of work.

### What didn't work

`rg -n '^## ' docs/{guide,design}.md` reported `No such file or directory`. I read the files in packages/toolkit/docs. `node -e "const ts=require('typescript'); console.log(typeof ts.createSourceFile,typeof ts.forEachChild);"` printed `undefined undefined` for the installed 7.0.2. Node stripTypeScriptTypes removed the type-only import in a small probe. I will separate runtime loads from source references.

### What I learned

The extraction and current histories include both IR changes and unrelated package services.

### What was tricky to build

The previous Git counts have one denominator per workspace. A commit may contribute to several rows.

### What warrants a second pair of eyes

Surface exposed to consumers.

### What should be done in the future

Collect the history, dependency graph and actual load observations.

### Code review instructions

Read design-doc/01 and `packages/mid/src/index.ts`.

### Technical details

Worktree 4b86034, local main 557aa51, common ancestor 82502c2. A sibling directory named js-040 had a different branch and no ticket with the requested ID.

## Step 2 — Separate changes to a package from changes to its definition

Commit `9f6f1d5` set out the audit and the four pending designs. I measured two Git snapshots and ran a separate source-loading experiment. Both distinguish the responsibilities in a workspace from the costs a caller actually incurs.

### Prompt Context

See Step 1 for the verbatim request. I interpreted this step as part of the dependency audit and publication, with follow-up implementation deferred.

### What I did

- Wrote `scripts/01-audit.py` to emit per-file classifications, import records, commit lists and per-owner totals for two pinned trees.
- Read all fifteen changes to `ir.ts` and checked whether the same changes affected an app or the backend.
- Probed the decoder with a minimal module and then a function returning 42. Wrote `scripts/02-load.mjs` to count distinct Mid source modules in fresh Node processes and compare the JSON representation of the latter decode with a smaller set of exports.

### Why

The earlier denominator excluded the Game Boy compiler. The old package total also included optimizer changes with no new IR operation. A static type dependency, a loaded module and a joint edit measure different things.

### What worked

`python3 "$A/scripts/01-audit.py"` reported 284 source commits on the branch and 184 on main. Across 228 application changes on the branch, 37 touched Mid and 12 touched its definition file. The in-memory export experiment reduced Mid files loaded by the decoder from 38 to 5, counting the modified entry in both cases. The real profile subpath loaded one.

### What didn't work

The first `node --conditions=ctk-source "$A/scripts/02-load.mjs"` reported `Error: spawnSync /home/manuel/.nvm/versions/node/v24.18.0/bin/node EPERM`. The following `cat "$A"/sources/load.tsv` reported `No such file or directory`. The same Node command succeeded outside the sandbox with approval. While previewing diffs, `git diff "$h^" "$h" -- packages/mid/src/ir.ts |grep '^[+-][^+-]' |cut -c1-115 |head -3` printed `cut: write error: Broken pipe` twice when head stopped reading. This was display truncation and did not enter the tables.

### What I learned

The private Mid definition actually loads six Mid implementation files. The decoder only needs the format and value definitions. The two dependency sets overlap in numeric, SIMD and opcode support.

### What was tricky to build

The local main snapshot and this worktree share the extraction history but diverge. Static imports are recognized by source syntax. Bare side-effect imports and computed loads would require a different observation. The optional source hook is process-local.

### What warrants a second pair of eyes

Review file scope, especially the source root for GB, how type-only files are counted and the exclusion of merge commits. No production behavior or performance conclusion follows from the one decoder case.

### What should be done in the future

Write design-doc/02 with the diffs, exception case and concrete ownership recommendations.

### Code review instructions

Read `sources/branch-mid-edits.tsv`, inspect `git show d66fac1 -- packages` and compare `sources/load.tsv` with `packages/mid/src/index.ts`.

### Technical details

Commands above assume `A` is the path to this ticket from the repository root. Node v24.18.0 with `--conditions=ctk-source` was used for the load probe. No whole-program builds, timing runs, or correctness suites were needed.

## Step 3 — Follow the ownership of arithmetic, exceptional edges and module metadata

The measurement checkpoint is `c79c941`. The full technical review is in design-doc/02. I updated all four open designs with what the source review established and kept their implementation tasks pending.

### Prompt Context

See Step 1 for the verbatim request. I interpreted this step as part of the dependency audit and publication, with follow-up implementation deferred.

### What I did

- Read every definition diff and checked representative changes that left Mid alone. Reconciled the 37 joint application edits with 12 edits to the definition file.
- Traced `i32.add_overflow`, the module shell and function renumbering, both garbage collection policies and the private enumeration definition. Compared each with the smallest local alternative.
- Followed `catch_branch` through translation and lowering, and checked the saved TurboFan and native comparisons for the renderer. Reviewed the indexed getter exclusion and the difference between returning and terminal misses.

### Why

The strongest shared obligations are semantic. A total number of operations or packages cannot show whether a client has to know a JavaScript handler convention.

### What worked

All fifteen definition hashes occur in the report. The five earlier instruction counts match CTK-JS-030. A path and fence check found no missing code references or broken CTK-046 index links. `docmgr doctor --ticket TICKET --stale-after 30` passed for all five IDs. The explicit `Mid.ops.size` probe returned 241.

### What didn't work

No audit or validation commands failed in this step. A first draft referred to `Lower.run`. Checking `packages/toolkit/src/lower.ts:23` gave the actual class name `Lowering` and I corrected the reference.

### What I learned

The renderer's generic comparisons follow from a TJS eligibility decision. One common arithmetic predicate has a portable expansion and an x64 optimization. `opt/dead.ts` rewrites function numbers in both the program and its external description.

### What was tricky to build

The two saved V8 compilations both kept the shared string check. The eager exit at 1386 was a separate named access. A file count, operation count, dynamic call count and elapsed time each answer different questions.

### What warrants a second pair of eyes

The proposed consistency check is limited to completed C and JS modules with their existing conventions. It should compare normalized signatures. An in-range but wrongly retargeted export needs a behavior check. No defect or speedup is claimed.

### What should be done in the future

Publish the complete article in go-go-parc, then close only CTK-046. The proposed first implementation is CTK-JS-040.

### Code review instructions

Read design-doc/02 sections 3–4 against `sources/*history.tsv` and `branch-mid-edits.tsv`, then sections 6–9 alongside `opt/dead.ts`, `ssr-mid.ts`, `translate.ts`, `whole.ts` and `maps.ts`.

### Technical details

The source and control-flow diagrams describe different things. The latter is proposed behavior. I reused existing processed trace evidence. There was no new whole-program compilation, timing run, gate or suite.

## Step 4 — Publish the complete audit and close CTK-046

The report and updated designs are in local compiler commit `4315155`. The vault commit is `689834e0e2c638fe392057e1c4230ed0d0479589` on go-go-parc main.

### Prompt Context

See Step 1 for the verbatim request. I interpreted this step as part of the dependency audit and publication, with follow-up implementation deferred.

### What I did

Fetched the vault's main branch, confirmed no divergence, and wrote `Research/2026/12/12/ARTICLE - How much of Compiler Toolkit depends on Mid.md`. Added the two verified Obsidian links. Compared the body with design-doc/02 before committing only the new note. Pushed the vault, checked task `kgod`, closed CTK-046 and ran the doctor on all five tickets.

### Why

A reader of the vault should be able to follow the analysis without opening the worktree. Only the vault was meant to be published.

### What worked

`git -C "$V" ls-remote origin refs/heads/main` returned the same full commit ID as the vault's HEAD. `docmgr doctor --ticket TICKET --stale-after 30` passed for CTK-046, CTK-047, CTK-048, CTK-049 and CTK-JS-040 after closure.

### What didn't work

No publication errors. The two unrelated untracked vault paths under Research/2026/11/26 remained untouched.

### What I learned

The report can be read alongside the enumeration and V8 studies. The new source loading evidence and history are independent of their timing results.

### What was tricky to build

The compiler repository and vault have separate histories. The compiler work remains local.

### What warrants a second pair of eyes

The runtime value of the proposed local string fallback is still unmeasured.

### What should be done in the future

Stop here. CTK-JS-040 is a recommendation only.

### Code review instructions

The index links the pinned vault article, reproduction scripts, analysis and all four open designs.

### Technical details

The vault copy preserves every section and both diagrams. No push of compiler-toolkit or pull request.
