---
Title: Sustained execution and recovery diary
Ticket: CTK-CL-018
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/90-observe.mjs
      Note: History-derived exposure and independent process counters
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/90-probe.mjs
      Note: Probe real overlap, retirement and closure
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/91-churn.mjs
      Note: Single-name and compiled-file live set controls
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/91-pilot-raw.txt
      Note: Initial dual-architecture observations
ExternalSources: []
Summary: Reproducible observations of ownership turnover, resource pressure and recovery in live sessions.
LastUpdated: 2026-12-16T01:52:48.092081347-05:00
WhatFor: Record methods, commands, failures, fixes and commit identities for task z54a.
WhenToUse: When reviewing endurance findings or reproducing a failed recovery path.
---

# Sustained execution and recovery diary


## Step 1 — Ground the exposure and fault matrix in real owners

The installation work ended at `af8ff20`. I took the sustained-execution and recovery part of CL-018 in the same worktree. Merge `a98a6ae7b40eb7ec539660e45795fd35ea1be687` brought in the coordinator's latest reader and image qualification. Before implementing any endurance probe, I wrote [the design and implementation guide](../reference/90-sustained-execution-ownership-and-fault-recovery.md).

### Prompt Context

**User prompt (verbatim)**

> ok, the goal is to create an industrial-grade lisp compiler. continue following the roadmap and for whatever tickets ahead of you Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> As you then go trough the tickets and work (in parallel subagents or serially), before you start a ticket, make sure to flesh out the design document in full with all the gained new knowledge, and then start working on them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>
> Do add some "retrospective" tickets in there that are used to assess and refactor and tighten up things and take a step back, to stay in line with building a powerful reusable toolkit, using common lisp as a pressure point to make the thing coherent, elegant, reusable, consistent, around a set of sound core components.
>
> Leverage the fact that we can so easily define IRs and compiler passes and different approaches to be bold and not hesitate to run experiments and try different avenues.
>
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Qualify task `z54a` with controlled VM and native sessions, explicit owners, reproducible interruption paths and durable observations. The coordinator owns the release guide, ticket administration, reMarkable and vault.

**Inferred user intent** A sustained run should establish behavior under real repeated work and interruption. The release report must show what was exercised and where claims remain conditional.

### What I did

Read the parent guide sections on sustained execution and known-owner experiments. Read both CL-017 retention drivers and the final x64 and AArch64 logs. Reviewed the existing CL-016 activation observer, mapping probe, resource ownership tests, debugger API and recovery tests, file loader, heap reservation path and SQLite callback tests. Created separate docmgr reference and diary files and assigned both prefix 90.

### Why

A benchmark of a tiny loop measures neither how an obsolete compiled function is retired nor whether a failing request leaves a service usable. The prior application reload supplies an empirical number of source files, programs and native owners. Those counts support a finite experiment without guessing a production service lifetime.

### What worked

Both CL-017 terminal rows report 1,709 programs, 4,534 links and 3,866 releases. There were 43 source components. The difference of 668 links provides a live retention workload, the 1,709 prior programs size each stable phase and the 4,534 links size the single-name control. `Machine.describe` prunes after collection, so the observation order can be checked against independent Linux mappings.

### What didn't work

The initial search used `rg -in 'long .*redef|redefin.*[0-9],?[0-9]{2,}|[0-9],?[0-9]{2,}.*redefin|suspension.*collect|pending cleanup' ttmp/2026/12/*/CTK-CL-0{15,16,17}*/{design-doc,log,reference,tasks.md}` and zsh reported `zsh:1: no matches found: ttmp/2026/12/*/CTK-CL-015*/reference`. A search using `--glob '*.md'` over the full ticket directories established the available evidence. Source searches initially included nonexistent paths `apps/common-lisp/src/world/debug.ts`, `apps/common-lisp/src/world/paths.ts` and `apps/common-lisp/src/world/native-policy.ts`. The first two reported `No such file or directory (os error 2)`. The last reported `rg: apps/common-lisp/src/world/native-policy.ts: IO error for operation on apps/common-lisp/src/world/native-policy.ts: No such file or directory (os error 2)`. The actual files are `debugger.ts`, `file-loader.ts` and `native-abi.ts`. I also spotted and removed a three-line tool-output truncation notice while editing the initial reference header.

### What I learned

The 4,097 figure in `packages/run/test/window.test.ts` concerns calls through a loaded window. It is not a measured Lisp edit count. I checked with the coordinator, who agreed to size the extended churn from the actual earlier application evidence.

### What was tricky to build

A closure word copied into a JavaScript array carries no root in the Lisp heap. Conversely, the previous submission's returned values remain roots until another submission. The test driver must retain closures explicitly but leave a scalar result at each boundary. The VM and native paths share host operations but have different executable ownership.

### What warrants a second pair of eyes

Review the distinction between invocation counts and elapsed exposure, and the split between intentional growth and release. Check that the proposed debugger nested evaluation reads dynamic values, while lexical variables are inspected through the actual frame description.

### What should be done in the future

Establish the exact fixture deltas with an observation probe, then run the fixed, growing and releasing schedules. Keep real fault and control records by architecture and backend.

### Code review instructions

Read the new design before the scripts. The CL-017 terminal reload rows and the existing forced-collection, fault and native release tests are its reference points.

### Technical details

```sh
git merge --no-stat --no-edit d2416f2 && git rev-parse HEAD
docmgr doc add --ticket CTK-CL-018 --doc-type reference --title 'Sustained execution, ownership and fault recovery' && docmgr doc add --ticket CTK-CL-018 --doc-type log --title 'Sustained execution and recovery diary'
mv ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/86-sustained-execution-ownership-and-fault-recovery.md ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/90-sustained-execution-ownership-and-fault-recovery.md && mv ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/log/86-sustained-execution-and-recovery-diary.md ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/log/90-sustained-execution-and-recovery-diary.md
rg -in 'long .*redef|redefin.*[0-9],?[0-9]{2,}|[0-9],?[0-9]{2,}.*redefin|suspension.*collect|pending cleanup' ttmp/2026/12/*/CTK-CL-0{15,16,17}*/{design-doc,log,reference,tasks.md}
rg -in 'long .*redef|redefin.*[0-9],?[0-9]{2,}|[0-9],?[0-9]{2,}.*redefin|suspension.*collect|pending cleanup' ttmp/2026/12/*/CTK-CL-0{15,16,17}* --glob '*.md'
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/90-sustained-execution-ownership-and-fault-recovery.md --file-note 'apps/common-lisp/src/world/machine.ts:Program pruning and native release' --file-note 'apps/common-lisp/src/world/heap.ts:Lisp reachability, arena size and reservation limit' --file-note 'apps/common-lisp/src/world/session.ts:Direct calls and submission cleanup' --file-note 'apps/common-lisp/src/world/debugger.ts:Live stop and restart ownership' --file-note 'apps/common-lisp/src/world/file-loader.ts:Positioned reads and cleanup' --file-note 'apps/common-lisp/src/world/native-abi.ts:Direct, guarded and service operations' --file-note 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/49-reload.mjs:Measured source-reload exposure' --file-note 'ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/49-window.mjs:Observation controls for retained native code' --file-note 'apps/common-lisp/test/sqlite.ts:Nested foreign transfers under collection'
docmgr validate frontmatter --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/log/90-sustained-execution-and-recovery-diary.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/90-sustained-execution-ownership-and-fault-recovery.md --suggest-fixes
```

## Step 2 — Check observations and submit four sustained schedules

Commit `82f74d9` recorded the design before implementation. I probed the selected APIs on a replacement of one definition before scaling the test. The first probe, the local phase pilot and Gate r8823 passed. Gate r8828 is the full run.

### Prompt Context

Continuing the request in [Step 1](#step-1--ground-the-exposure-and-fault-matrix-in-real-owners).

### What I did

Added [90-observe.mjs](../scripts/90-observe.mjs) for two concrete clients, the ownership probe and sustained schedule. It reads the exact CL-017 reload histories, derives the counts and seed, collects, verifies, prunes and reads process counters after a JavaScript turn. The Linux observer reports the number of generated mappings, open descriptors and own child processes, and the memory readings from Node. It discards all map lines. The worker alternates held and released sets, calls through the active symbol and the retained closure, and checks every retired closure and physical pool.

### Why

The package's ordinary owner test checks closure overlap and a mocked native close. The deployment question requires the real compiled definition, real ELF mapping retirement and unrelated host-memory observations. A mass of retained definitions also exercises the collector differently from only one current definition.

### What worked

At the local initial observation the library contributed 31 programs. One current definition, overlap, release and close gave 32, 33, 32 and 0 programs. The generated mapping counts on the corresponding native path were 1, 2, 1 and 0. The names and files remained fixed. The compiler creates an extra transient initializer for the mutable load-time cell, so cumulative links need not equal the number of permanent programs. The source and compiled-file variants passed on both architectures. The pilot produced all 172 planned cohort definitions, 602 call packets and 129 explicitly released roots per engine.

### What didn't work

No compiler or Gate failures. An initial status-display command was rejected by the orchestration parser with `SyntaxError: missing ) after argument list`. I corrected the shell string quoting and read the recorded log.

### What I learned

The two input logs yield seed 3875438509. The observer can check every generated program against actual live mappings. The prior library count is an observed value, not hard-coded in the new test. The full native job scheduling estimate is 24 minutes for the two processes, derived from the slower pilot and counts. Raw timestamps support statements about exposure only.

### What was tricky to build

The previous packet held by the session must be scalar at an ownership boundary. The driver never keeps a compiled graph in the history, and records observations only after `measure` prunes. Checks for active closures use the current cell and old retained roots independently. The last partial group is carried through exactly.

### What warrants a second pair of eyes

Review what is measured before the host `/proc` snapshot and how the initial capacity, descriptor baseline and owner changes are distinguished. The held phase of the single-name control intentionally keeps just its first predecessor. The other superseded words are tracked as numeric identifiers only.

### What should be done in the future

Preserve complete rows for each long job, independently reconcile their endpoints and inspect claims under both checking modes. Implement the recovery and fault cases while the long runs execute.

### Code review instructions

Begin with [the first raw rows](../sources/90-first-results.txt), then [the two-architecture pilot](../sources/91-pilot-raw.txt). [91-churn.ts](../gate/91-churn.ts) declares the full pressure jobs and the distinct pilot.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/90-endurance.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/endurance-probe; npm run -s gate -- unlink 90-endurance.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/90-endurance.ts ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/91-churn.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 075da21 --no-supersede --suites cl/endurance-probe,cl/churn-pilot; npm run -s gate -- unlink 90-endurance.local.ts 91-churn.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r8823
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/91-churn.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/churn-pilot; npm run -s gate -- unlink 91-churn.local.ts
for arch in x64 arm64; do for suite in endurance-probe churn-pilot; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8823 cl/$suite@$arch --tail 62; done; done
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/91-churn.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 075da21 --no-supersede --suites cl/churn-vm-single,cl/churn-vm-cohort,cl/churn-native-single,cl/churn-native-cohort; npm run -s gate -- unlink 91-churn.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r8828
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/log/90-sustained-execution-and-recovery-diary.md --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/90-observe.mjs:History-derived exposure and independent process counters' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/90-probe.mjs:Probe real overlap, retirement and closure' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/91-churn.mjs:Single-name and compiled-file live set controls' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/91-pilot-raw.txt:Initial dual-architecture observations'
```
