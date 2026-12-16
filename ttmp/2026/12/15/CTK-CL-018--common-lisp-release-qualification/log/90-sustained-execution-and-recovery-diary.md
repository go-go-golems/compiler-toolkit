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
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/92-faults.ts
      Note: Both toolkit modes on both hosts
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/90-observe.mjs
      Note: History-derived exposure and independent process counters
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/90-probe.mjs
      Note: Probe real overlap, retirement and closure
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/91-churn.mjs
      Note: Single-name and compiled-file live set controls
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/92-recovery.mjs
      Note: Nested handlers and finite arena recovery
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/93-load.mjs
      Note: Positioned read interruption
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/94-native.mjs
      Note: All suspendable kinds, guard invalidation and pending cleanup
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/95-sqlite.mjs
      Note: Nested C row ownership and transfer packets
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/91-pilot-raw.txt
      Note: Initial dual-architecture observations
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/94-first-local.txt
      Note: Preserved first missing service observation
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

## Step 3 — Exercise suspension, cleanup and ordinary continuation under faults

The ownership probe and replacement drivers are commit `5ec3104`. I submitted the long matrix as r8828 before starting four smaller fault suites. Each suite runs through Gate in tmux. Two separate Node invocations test toolkit checks off and on. A fresh session isolates each family. Every repeated attempt in one family must reuse its actual world, including the next ordinary request.

### Prompt Context

Continuing the request in [Step 1](#step-1--ground-the-exposure-and-fault-matrix-in-real-owners).

### What I did

Built `92-session.mjs` on the existing Session, World, Heap, printer and native builder. Added a nested handler fixture, ordinary and duplicate-name restart choices, an explicit ABORT, an unhandled condition, and a repeatable finite heap budget. Added a real root-relative Linux file provider, split the inner load after a complete form and retained the original handle's read and close paths. Added a compact control-flow and guard corpus compiled in four variants.

### Why

Reopening a session after a failure would mask leaked handlers, bindings and code owners. A single handler would miss relative search order. A missing-file example would skip positioned reads on a real descriptor. An observer limited to nonzero machine-code calls would miss immediate services whose pending state must also survive collection.

### What worked

Local x64 Gate ran all three suites in both checks modes. The final debugger trial made 129 stops per profile, with 129 protected cleanups, exact handler order and no additional program owners. The arena budget derived from a warm run was 4,096 words. Each of 43 refusals ran a small allocating cleanup, then the next pressure call completed. LOAD opened and closed 172 handles per profile, including 43 interrupted reads. Each resumed request saw the expected package, readtable and pathname. The native service fixture reached every currently suspendable opcode with the built-in choices and with specialization disabled.

### What didn't work

- `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/92-faults.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/fault-native; npm run -s gate -- unlink 92-faults.local.ts` failed in `94-native.mjs` at the complete opcode comparison. The diagnostic in [94-first-local.txt](../sources/94-first-local.txt) reads `AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:` with `-   'function',` in the diff. The observation has `"missing":["function"]`. This was a coverage gap. Every function cell in that fixture was bound. I added `(handler-case #'absent (undefined-function () :undefined))`. The rerun reached the actual function-cell guard and condition handler.
- A file lookup, `head -28 ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/6*sqlite*.ts`, printed `zsh:1: no matches found: ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/6*sqlite*.ts`. A content search located `67-foreign.ts` and `74-query.ts`.

### What I learned

The host heap reservation reports `92-budget.lisp:339: heap word limit exceeded`. Neither the Lisp STORAGE-CONDITION handler nor the debugger ran on that path. There is enough headroom for this bounded fixture's cleanup. This does not establish recovery from arbitrary system out-of-memory conditions. A bound operator usually stays in generated code. An unbound function cell forces the guard to request a service at the original PC.

### What was tricky to build

The observer must save the old arithmetic callable in a persistent root while the private world changes its function cell. It restores the original even if an assertion fails. The observer itself can abort a service. The interruption is armed only after PROTECT and before SCOPE. A separate Lisp exit supplies the same saved-value witness on unobserved paths. The source uses 3 so addition and multiplication produce distinct integers. Replacing the arithmetic callable never repeats the preceding visible store.

### What warrants a second pair of eyes

Review the exact 26-entry operation list against `apps/common-lisp/src/world/native-abi.ts`. The test records both event and physical invocation counts. A large service count alone supplies no proof of native execution. A successful LOAD after interruption checks that both the prefix and body executed exactly once on that subsequent request.

### What should be done in the future

Run the synchronous nested C case against cached SQLite, then combine the four suites across both release hosts and reconcile the full endurance records.

### Code review instructions

Open [92-recovery.mjs](../scripts/92-recovery.mjs), [93-load.mjs](../scripts/93-load.mjs) and [94-native.mjs](../scripts/94-native.mjs) with their sibling Lisp sources. Follow the direct Session.call on the subsequent request. Check the raw logs for the cleanup packet and native service counts.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/91-churn.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 075da21 --no-supersede --suites cl/churn-vm-single,cl/churn-vm-cohort,cl/churn-native-single,cl/churn-native-cohort; npm run -s gate -- unlink 91-churn.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r8828
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/92-faults.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/fault-recovery; npm run -s gate -- unlink 92-faults.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/92-faults.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/fault-recovery; npm run -s gate -- unlink 92-faults.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/92-faults.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/fault-load; npm run -s gate -- unlink 92-faults.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/92-faults.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/fault-native; npm run -s gate -- unlink 92-faults.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/92-faults.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/fault-native; npm run -s gate -- unlink 92-faults.local.ts
```

## Step 4 — Exercise nested database calls and unwind through C

The same two-engine fixture now exercises a real SQLite amalgamation. The first local Gate run completed all four profiles. I submitted the combined fault matrix as r9050 for x64 and arm64. No production code has changed.

### Prompt Context

Continuing the request in [Step 1](#step-1--ground-the-exposure-and-fault-matrix-in-real-owners).

### What I did

Reused `sqlite(directory).get('module')` and evaluated `sqliteSource` in fresh sessions. Each outer query visits ordered rows of a small in-memory table. Each row calls SQLite again for the aggregate. The callback can complete, request early termination, signal a Lisp error with the current row, or cross both native invocations by throwing a two-value packet. An observation in the protected cleanup collects again before closing the handle. Every test follows that transfer with a new query on a fresh database.

### Why

The 3-row fixture distinguishes completion from stopping at the first row. The first returned string includes two different-width Unicode code points. The follow-up query executes `sqlite_version()` and checks `3.54.1` instead of accepting a printed message as evidence of database operation. Reusing the earlier CL-017 fixture alone would test only one of each exit and would not expose accumulation over repeated callbacks.

### What worked

Local x64 VM and native sessions in both checks modes each reached 172 completed protected calls and 688 observations. In [95-first-local.txt](../sources/95-first-local.txt) counts progress from `[1,2,1]` at the outer row through `[1,3,2]` at the inner row to `[1,1,0]` in cleanup. Each count includes the observing host call. At idle they are `[0,0,0]`. After the full series there are still 35 programs and 21 descriptors in each profile. The native record has 11,137 invocations after loading the definitions.

### What didn't work

A source discovery command, `rg -n '(inputs:|workspaces:)' tools/gate/src/config*.ts |head -8`, reported `zsh:1: no matches found: tools/gate/src/config*.ts`. I switched to searching the directory with an explicit `--glob '*.ts'`. The test itself had no local failure.

### What I learned

The observation in cleanup can still see one handle and one host call even though both SQLite callbacks have unwound. Checking for zero there would misdescribe the ownership protocol. After explicit close, the host returns to idle and the transfer values remain valid.

### What was tricky to build

The host diagnostic operation is itself a counted call. A separate condition observer is unnecessary. The test directly checks the Lisp row error message and exported arrays, then checks every callback lease and the next request. The Gate configuration requires the cached SQLite files using the existing precondition script. Local suite logs support reserving four minutes for SQLite and two minutes for the other cases as scheduling estimates.

### What warrants a second pair of eyes

Check that the C source is from the pinned amalgamation and that this fixture exercises a synchronous callback inside a second synchronous callback on the same database handle.

### What should be done in the future

Collect the two-host verdict and raw rows. Preserve the compressed ownership history separately from its summaries.

### Code review instructions

Review [95-sqlite.lisp](../scripts/95-sqlite.lisp) with [95-sqlite.mjs](../scripts/95-sqlite.mjs). Compare the host counts with the contribution of COLLECT-ROW itself on each path.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/92-faults.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/fault-sqlite; npm run -s gate -- unlink 92-faults.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/92-faults.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --detach --base 075da21 --no-supersede --suites cl/fault-recovery,cl/fault-load,cl/fault-native,cl/fault-sqlite; npm run -s gate -- unlink 92-faults.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r9050
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/log/90-sustained-execution-and-recovery-diary.md --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/92-faults.ts:Both toolkit modes on both hosts' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/92-recovery.mjs:Nested handlers and finite arena recovery' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/93-load.mjs:Positioned read interruption' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/94-native.mjs:All suspendable kinds, guard invalidation and pending cleanup' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/95-sqlite.mjs:Nested C row ownership and transfer packets' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/94-first-local.txt:Preserved first missing service observation'
docmgr validate frontmatter --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/log/90-sustained-execution-and-recovery-diary.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/90-sustained-execution-ownership-and-fault-recovery.md --suggest-fixes
```

## Step 5 — Reconcile the full definition histories and isolate residual RSS

Commit `2928c42` contains the fault drivers. The sustained execution matrix finished independently. I retrieved all eight Gate job logs, stored the raw bytes in one gzip file and checked their identities, schedules, counters and ownership using a ticket-only Node script. The records include 16 distinct processes.

### Prompt Context

Continuing the request in [Step 1](#step-1--ground-the-exposure-and-fault-matrix-in-real-owners).

### What I did

Read all START, SAMPLE and END records. Verified coverage of host, checks mode, backend and series. Reconstructed the expected sample sequence and changes to live references. At each point, verified that packets already observed equal one per installed definition plus the prior observations' active and held rechecks. Recorded capacity, used memory, mappings, descriptors, individual UTC spans and physical invocations. Added the per-profile endpoints, limits and a design addendum for controlled allocator attribution to the reference guide.

### Why

A completed Gate job could, in principle, have delivered an incomplete fetched log. Reconstructing all phase boundaries and packet counts catches gaps. Tallying only the current definitions would miss the overlap and draining intervals. Comparing post-collection owners to the observed capacity separates one exact source of memory retention from the other host-level effects.

### What worked

Gate r8828 passed all 8 jobs with no reuse. The local `cl/churn-records` assessment passed on its first request. The 2,341,865-byte raw output compressed to 217,038 bytes with `gzip -n`. Its pre-compression SHA-256 is `49fbbd948950f4cc21025b41b5ba65623034adaa87e5917dbe96e12349963ec8`. All 3,280 samples reconciled. There were 69,304 installations, 251,096 checked packets and 33,536 explicit releases. Both native series together executed 1,039,036 physical entries.

### What didn't work

No job or reconciliation failures. The RSS endpoints did not return to their starting value in most processes. That observation is preserved rather than normalized away. It warrants a targeted host memory investigation.

### What I learned

All 8 cohorts retained exactly 196,608 extra ArrayBuffer bytes, matching the 24,576 extra arena words. In contrast the largest RSS increase was 38.953125 MiB. The x64 VM also grew its total V8 heap capacity. A separate x64 native case had unchanged total V8 capacity and over 21 MiB of additional resident pages. These observations do not identify all remaining owners.

### What was tricky to build

One sample logs its packet counter before invoking the live roots. The reconciliation adds those invocations at the *next* checkpoint. Growth holds roots until the drain. The single-name series intentionally keeps only the predecessor at each interval, so its explicit release count is the number of intervals. Every replaced handle is still checked by the live driver.

### What warrants a second pair of eyes

The reported 500.803 seconds is the longest individual observed session. It is not an uptime guarantee. The two hosts have different Node versions. The largest resident change is about +39 MiB when using the actual bytes. My first progress note subtracted two rounded integer endpoints and understated this by about one MiB.

### What should be done in the future

Probe a private, isolated allocation observation and free-page release through the current Node-API builder. Compare a no-op and a trim only after a separate measured-peak rehearsal, preserving the original r8828 observations.

### Code review instructions

Inspect [96-assess.mjs](../scripts/96-assess.mjs) and [the resulting table](../reference/90-sustained-execution-ownership-and-fault-recovery.md#fixed-set-observations-by-profile). The [raw compressed log](../sources/91-full-raw.txt.gz) also contains the Gate identity for each job.

### Technical details

```sh
for arch in x64 arm64; do for suite in churn-vm-single churn-vm-cohort churn-native-single churn-native-cohort; do ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r8828 cl/$suite@$arch --tail 1500; done; done
wc -lc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/91-full-raw.txt
sha256sum ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/91-full-raw.txt
gzip -n ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/91-full-raw.txt
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/96-assess.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/churn-records; npm run -s gate -- unlink 96-assess.local.ts
docmgr doc relate --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/90-sustained-execution-ownership-and-fault-recovery.md --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/91-churn.mjs:Single-name and file histories' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/96-assess.mjs:Independent packet and owner reconciliation' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/91-full-verdict.txt:r8828 completed matrix' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/91-full-raw.txt.gz:Raw observations from uu and bling' --file-note 'ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/96-first-local.txt:Per-profile measured endpoints'
docmgr validate frontmatter --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/log/90-sustained-execution-and-recovery-diary.md --suggest-fixes && docmgr validate frontmatter --doc ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/reference/90-sustained-execution-ownership-and-fault-recovery.md --suggest-fixes
```
